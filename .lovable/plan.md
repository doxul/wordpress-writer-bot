## Phase 2: Reorder bio cascade — Wikipedia → Bing/DDG/Yahoo → Searlo → Perplexity (last resort)

Goal: cut Perplexity Sonar from ~6 calls per Net Worth article down to 0–1 by making it a true fallback. Reorder the cascade so cheap/free sources run first, Searlo (Google scraping) runs third, and Perplexity only fires when key fields are still missing.

All work is in `supabase/functions/generate-post/index.ts`. Net Worth template/prompts/headings stay locked.

### Target order (per subject)

```text
1. Wikipedia       — Wikidata + REST summary + Infobox      (free)
   1b. IMDb + FamousBirthdays (cheap tertiary, keep as-is)
2. Bing KP + DuckDuckGo (parallel)                          (free scraping)
   2b. Yahoo Search HTML scrape (NEW)                       (free scraping)
3. Searlo — Google KP + snippets + socials site: probe      (paid, cheap)
   3b. Searlo bio-fill loop + Mistral extraction pass       (existing)
4. Perplexity Sonar — ONLY if critical fields still missing (paid, expensive)
```

Sufficiency short-circuit runs after each step so most articles stop early.

### Concrete changes

#### A. `runBioCascade` reorder (lines 3796–4165)

1. **Keep Step 1 (Wikipedia + Wikidata + Infobox) as-is** — already first.
2. **Keep IMDb (Step 2) and FamousBirthdays (Step 3) as-is** — they're cheap and useful.
3. **Move current Step 5 (Bing + DDG) up to run BEFORE Searlo.** New Step 4.
4. **Add `fetchYahooSearch(name)`** alongside Bing/DDG in the same `Promise.allSettled`. Parses `https://search.yahoo.com/search?p=...` HTML for KP-style facts (DOB, birthplace, height, spouse) using the same regex/snippet pattern already used in `fetchDuckDuckGo`. Returns `Record<string,string> | null`. Label: `'yahoo'`.
5. **Demote Searlo (current Step 4 `searlo-primary` + Step 5a socials probe + Step 5b bio-fill loop) to Step 5.** Only run it if key bio fields (`birthDate`, `birthPlace`, `spouse`/`partner`) OR ≥2 socials are still missing after Wikipedia + Bing/DDG/Yahoo.
6. **Add a final sufficiency gate before returning.** Compute `cascadeSufficient = !!birthDate && !!birthPlace && (spouse||partner) && socialsCount >= 2`. Attach it to the returned object: `{ data, sources, sufficient }`.

#### B. Perplexity bio pipeline — make it conditional (lines 4167–4254)

Currently runs unconditionally in parallel with `runBioCascade`:
```ts
const searchResultsPromise = Promise.all(bioQueries.map(q => perplexitySearch(q))); // 6 calls
const bioCascadePromise = runBioCascade(bioSearchName);
const [..., bioSearchResults, bioCascadeResult] = await Promise.all([...]);
```

Replace with sequential gating:

1. **First await `runBioCascade` only.** Drop it from the big `Promise.all` and run before it. Other parallel work (AI calls, YouTube, image) still parallelizes — bio cascade becomes its own short await.
2. **If `bioCascadeResult.sufficient === true`** → skip `bioQueries`, skip the Sonar-pro extraction call, skip Perplexity entirely. Set `bioSearchResults = []`, `allSnippets = ''`, `bioData = {}`. Log `Perplexity skipped: cascade sufficient`.
3. **If not sufficient** → run only the Perplexity queries needed for the *missing* fields, not all 6. Build `bioQueries` dynamically:
   - missing `birthDate` → add date-of-birth query
   - missing `birthPlace`/`nationality` → add birthplace query
   - missing `height` → add height query
   - missing `spouse`/`children`/`parents` → add family query
   - missing ≥2 socials → add socials query
   - profession query only if `profession` missing
   This drops the typical case from 6 → 1–3 Perplexity calls.
4. **Skip the Sonar-pro extraction call (line 4245)** when `bioQueries.length === 0`. Otherwise keep it as-is.
5. **Keep the existing PRIORITY MERGE (line 4256)** — cascade still wins over Perplexity for any field both filled.

#### C. Add Yahoo parser

New function `fetchYahooSearch(name)` near `fetchDuckDuckGo` (line 2940). Mirrors DDG's pattern:
- `fetch('https://search.yahoo.com/search?p=' + encodeURIComponent(name + ' biography'))` with a realistic UA + 8s timeout.
- Parse the result page HTML for the "About" knowledge card if present.
- Extract DOB, birthplace, height, spouse, profession via the same regex set used in `fetchDuckDuckGo`.
- Return `Record<string,string> | null`. Log `Yahoo: bytes=… parsedFields=[…]`.

#### D. Logging additions

- After each step in `runBioCascade`, log `[name] cascade after <step>: filled=[…] missing=[…]`.
- Before Perplexity decision: `Perplexity gate: sufficient=<bool>, queries=<n>`.
- Final cost log already exists; extend it: `Bio cost: wiki=1 bing=1 ddg=1 yahoo=1 searlo=<n> perplexity=<n>`.

### What does NOT change

- Net Worth template structure, headings, prompts — locked.
- Phase 1 Searlo socials harvester for the final social-URL merge (lines 4503+) — untouched.
- `generateWithPerplexity` helper for non-bio data-critical sections (heading figure, etc.) — untouched. Phase 2 only targets the bio extraction pipeline.
- Mistral cleanup/refine pass at the end of the cascade — untouched.
- All field validators, social URL canonicalization, regex fallbacks (Step C, lines 4273+) — untouched.

### Acceptance checks

Generate 3 Net Worth articles (1 mainstream celeb, 1 mid-tier, 1 obscure) and inspect logs:

1. Mainstream (e.g. Tom Cruise): `Perplexity skipped: cascade sufficient`. Total Perplexity bio calls = 0.
2. Mid-tier: `Perplexity gate: queries=1` or `2`. Total Perplexity bio calls ≤ 2.
3. Obscure: `Perplexity gate: queries=3+`. Cascade still fills core via Sonar fallback.
4. No regression in final `bioData` field coverage vs. current pipeline (compare `Bio source map:` log).
5. `Bio cost:` log shows perplexity count down ~80% on average.

### Risks

- **Yahoo HTML is brittle** and changes layout. Treat as best-effort: failures are silent and the cascade still proceeds to Searlo.
- **Mid-tier subjects with no Wikipedia page** may now skip too aggressively. Mitigation: sufficiency gate requires birthDate + birthPlace + spouse/partner + 2 socials — strict enough that thin cascades fall through to Searlo and (if needed) Perplexity.
- **Removing parallel Perplexity** adds latency for obscure subjects (cascade runs first, then Perplexity sequentially). Net: +1–3 s for the 10–20% of articles that still need Perplexity. Mainstream articles get FASTER because 6 Sonar calls + Sonar-pro extraction are skipped entirely.

### Out of scope

- Removing Perplexity from `generateWithPerplexity` heading/figure calls.
- Adding more bio sources (Forbes, IMDb Pro, etc.).
- Template or prompt edits.
