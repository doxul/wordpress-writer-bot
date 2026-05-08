## Goal

Restructure the At-a-Glance bio source cascade so that authoritative biographical sites are tried in this strict priority order, and Searlo/Google is only used to fill remaining gaps:

```
1. Wikipedia (Wikidata + REST summary + Infobox)   ← primary
2. IMDb bio page                                    ← new
3. FamousBirthdays                                  ← new
4. Google / Bing / Searlo snippets + KP             ← gap-fill only
```

This keeps the existing template/prompt logic untouched and only changes how `bioData` is sourced inside `supabase/functions/generate-post/index.ts`.

## Changes

### 1. Reorder cascade in the bio-fetch block (~lines 2890–3010)

Replace the current "Searlo first, then Bing/DDG/Wiki in parallel, then Searlo gap-fill" order with:

```text
fetchWikipedia(name) + fetchWikipediaInfobox(name)   // parallel
  → if missing fields: fetchImdbBio(name)
  → if still missing : fetchFamousBirthdays(name)
  → if still missing : Searlo KP + snippets + Bing
```

The `merge(..., source)` helper already supports source-priority labels — Wikipedia merges first so its values win; later sources only fill empty keys.

### 2. New source: `fetchImdbBio(name)`

- Step A — find the IMDb name id via Searlo (`"<name>" site:imdb.com/name`) OR via a direct Google query through Searlo, extracting the first `imdb.com/name/nm\d+` URL.
- Step B — fetch `https://www.imdb.com/name/<nmId>/bio/` with a real User-Agent.
- Step C — parse with simple regex/cheerio-style string scans for:
  - Born / Birth date / Birth place
  - Height
  - Spouse(s) — including `<...>` block listing children count
  - Children
  - Parents (sometimes in "Family" / "Trivia")
  - Nicknames / Trade Mark
  - Net worth (rare)
- Returns `Record<string,string>` in the same shape as `fetchWikipedia`.

### 3. New source: `fetchFamousBirthdays(name)`

- Build slug: `name.toLowerCase().replace(/[^a-z0-9]+/g,'-')`.
- Fetch `https://www.famousbirthdays.com/people/<slug>.html`.
- If 404, do one Searlo lookup `"<name>" site:famousbirthdays.com` to find the actual slug, then fetch.
- Parse the "Family Life", "Birthday", "Birthplace", "Age", "Height" blocks — these are in stable `<p>` / `<span class="...">` patterns.
- Specifically extract spouse, children, parents, siblings from the "Family Life" paragraph using simple keyword anchors (`married`, `son`, `daughter`, `parents`, `mother`, `father`).

### 4. Keep alias / collision logic from the previous plan

Steps A–E from the existing `.lovable/plan.md` (alias-aware spouse normalization via Mistral, alias-aware cross-role sanitizer, parents guard, looser children validator, logging) still apply and run AFTER the new cascade.

### 5. Sufficiency short-circuit

Skip later sources once `bioData` has all of: `birthDate`, `birthPlace`, `spouse OR partner`, and at least 2 socials. This preserves the latency win that the current code gets from `searlo-primary`.

### 6. Logging

For each source, log: `Bio source <name>: filled=[k1,k2,...] missing=[...]`. Makes regressions like the Dreka Gates case obvious in edge logs.

### 7. Deploy + verify

- Deploy `generate-post`.
- Regenerate `dreka gates net worth` with `skip_duplicate_check=true`.
- Expected: Wikipedia wins on spouse → `Kevin Gates`; IMDb / FamousBirthdays fill children → `Islah Koren Gates, Khaza Kamil Gates`; parents stays `Unknown` (no contamination from spouse field).

## Files

- `supabase/functions/generate-post/index.ts` (only logic change)
- `.lovable/plan.md` (updated to reflect new cascade)

No DB, schema, or new secrets required — `MISTRAL_API_KEY` and `SEARLO_API_KEY` are already configured. IMDb and FamousBirthdays are fetched with public HTTP, no auth.

## Risk / notes

- IMDb pages are heavy HTML and rate-limit aggressive scraping. Mitigation: 1 request per generation, 8s timeout, polite UA, fail-soft (return null on any error so the cascade continues).
- FamousBirthdays slug guessing fails on some names; the Searlo fallback for the canonical URL handles that.
- Both sources are fail-soft: if either throws or times out, the cascade falls through to Google/Searlo exactly as today.
