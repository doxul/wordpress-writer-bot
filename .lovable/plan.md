## Goal

When the bio extractor runs, try sources in this strict order and stop as soon as one returns useful data:

1. **Google Knowledge Panel** (fixed parser)
2. **Bing** (Knowledge Card / answer box scrape)
3. **DuckDuckGo** (HTML endpoint + Instant Answer API)
4. **Wikipedia / Wikidata** (REST summary + entity properties)

No paid APIs. No Perplexity in the chain. Perplexity stays only as a deep fallback for prose snippets if all four fail (cheap, no change).

## Scope

Single file: `supabase/functions/generate-post/index.ts`. No DB / template / prompt / UI / bulk-generate / Listicle / Recipe / Info List changes.

## What gets fixed in the Google KP parser

The current parser (lines ~1809–1930) flattens all HTML into one string and runs label regexes. That's why `parsedFields=[]` on Ron Paul — Google's modern KP markup wraps each fact in `<div data-attrid="kc:/people/person:..."`, and the labels (`Born`, `Spouse`, etc.) are now inside nested spans separated by other tags, so the flat-text "Label: value" pattern misses them.

New parser strategy:

- **Primary**: extract by `data-attrid` blocks. Google uses stable attrid keys:
  - `kc:/people/person:date of birth` → birthDate
  - `kc:/people/person:place of birth` → birthPlace
  - `kc:/people/person:height` → height
  - `kc:/people/person:spouse` → spouse
  - `kc:/people/person:children` → children
  - `kc:/people/person:parents` → parents
  - `kc:/people/person:nationality` → nationality
  - `kc:/people/person:profession` / `kc:/common/topic:notable_for` → profession
  - `kc:/people/person:full_name` → fullName
  For each block, capture innerHTML up to the next `data-attrid=` or closing div, strip tags, keep the value portion (after the label span).
- **Secondary** (same response): the existing flat-text label regex, but with the label list expanded (`Date of birth`, `Place of birth`, `Spouse(s)`, `Partner`).
- **Tertiary**: parse the OpenGraph / JSON-LD `<script type="application/ld+json">` block Google sometimes embeds (`Person` schema with `birthDate`, `birthPlace`, etc.).
- Add `&num=10&hl=en&gl=us&pws=0&gws_rd=cr` to URL and rotate one of two desktop User-Agents per call to reduce empty responses.
- Log: `Google KP: status=200, bytes=X, attridFields=[...], textFields=[...], jsonLdFields=[...]` so we can see which path hit.

## New helpers (added near `fetchGoogleKnowledgePanel`)

### 1. `fetchBingKnowledge(name)`
- `GET https://www.bing.com/search?q=<name>&form=QBLH&setlang=en-US&cc=US`, desktop UA.
- Bing renders a right-rail "entity card" with class `b_entityTP` and labeled rows `<div class="b_vlist2col"><ul><li><span>Born:</span> ...</li>...`.
- Parser: extract the `b_entityTP` block, then for each `<li>` capture `Label: value` pairs. Map to the same field shape as Google KP.
- Bing also exposes `<meta itemprop="...">` tags inside the entity card — use those when present (`birthDate`, `birthPlace`, `nationality`, `height`).
- Returns same shape as Google KP, or `null` if no entity card / blocked.

### 2. `fetchDuckDuckGo(name)`
Two stages, both free and CORS-friendly from edge functions:
- **Instant Answer API** (JSON, no scraping): `https://api.duckduckgo.com/?q=<name>&format=json&no_html=1&skip_disambig=1`. The `Infobox.content` array contains `{label, value, data_type}` items — map labels (`Born`, `Spouse`, `Children`, `Height`, `Nationality`) directly. This is a published JSON endpoint, no rate limits in practice.
- **HTML fallback**: `https://html.duckduckgo.com/html/?q=<name>` if Instant Answer is empty — extract the abstract text and run the existing `Born` / `Born in` regex.

### 3. `fetchWikipedia(name)`
- **Step 1 – Wikidata entity lookup** (free, structured):
  - `GET https://www.wikidata.org/w/api.php?action=wbsearchentities&search=<name>&language=en&format=json&limit=1`
  - If a Q-id is returned: `GET https://www.wikidata.org/wiki/Special:EntityData/<Qid>.json`
  - Pull these properties (each has structured values, not free text):
    - `P569` date of birth → birthDate (format `+1935-08-20T00:00:00Z`, slice to `August 20, 1935`)
    - `P19` place of birth → resolve label via second `wbgetentities` call → birthPlace
    - `P27` country of citizenship → nationality
    - `P26` spouse → resolve label → spouse
    - `P40` children → count + first names → children
    - `P22` father / `P25` mother → parents
    - `P2048` height → height (with unit conversion)
    - `P106` occupation → profession
- **Step 2 – Wikipedia REST summary** as a backup for plain-language fields:
  - `GET https://en.wikipedia.org/api/rest_v1/page/summary/<name>` — gives a clean `extract` string. Run the existing snippet regexes against it for any field Wikidata didn't fill.

## Wiring in the bio pipeline (lines ~1932–2030)

Replace the current `Promise.all` of `[bioPromise, ...perplexityPromises, googleKpPromise]` with a sequential cascade for the *primary* bio fields:

```text
googleKp = fetchGoogleKnowledgePanel(name)
if (googleKp has ≥ 3 fields) → use it, skip the rest
else:
  bingKp = fetchBingKnowledge(name)
  ddg    = fetchDuckDuckGo(name)
  wiki   = fetchWikipedia(name)
  // Per-field merge in priority order
  for each field in [fullName, birthDate, birthPlace, nationality, height, spouse, children, parents, profession]:
     value = googleKp[field] || bingKp[field] || ddg[field] || wiki[field]
```

- Run Bing + DDG + Wikipedia **in parallel** (`Promise.allSettled`) only when Google returns < 3 fields, to keep latency capped at one round-trip.
- 8s timeout per source via `AbortController` (same pattern already used for Google).
- Each call wrapped in try/catch — one failing source never blocks others.
- Log one summary line per generation:
  `Bio source map: birthDate=google, birthPlace=bing, height=wikidata, spouse=ddg, parents=wikipedia`

Perplexity Step B JSON extraction stays in the file but is downgraded to a final fallback (only fills fields still `Unknown` after all four scrapers). This avoids burning Perplexity quota when free sources already answered.

## Socials

Out of scope this round — keep current Firecrawl → Google HTML chain. (User asked only about KP cascade.)

## Validation

- Regenerate Ron Paul (test mode, no publish) → expect `birthDate, birthPlace, nationality, spouse, children, parents` all populated, sources mostly `google` or `wikidata`.
- Regenerate a less-famous topic with no Google KP → expect Wikidata or Wikipedia to fill the table.
- Inspect logs for the new `Bio source map:` line and `attridFields=[...]` to confirm the new parser hit.

## Out of scope

- No new secrets, no Firecrawl, no paid APIs.
- No changes to socials extraction, templates, prompts, DB, UI, or bulk-generate.
- No re-publish of historical posts.
