## What's actually wrong on `/ron-paul-net-worth-3/`

Pulled the live post + the edge function logs. Two independent bugs are causing the "Unknown" rows:

### Bug 1 — Searlo integration is calling the wrong URL with the wrong auth header
Logs show: `Searlo: status=404 for query="tom cruise"`. Every Searlo call is 404'ing, so the entire Track B fallback (the whole reason you added the key) has never contributed a single field.

Current code (in `supabase/functions/generate-post/index.ts` ~line 2415):
```
https://api.searlo.tech/search?q=...     ← wrong
Authorization: Bearer <key>              ← wrong header
```

Searlo's real API (per their docs at searlo.tech/docs):
```
https://api.searlo.tech/api/v1/search/web?q=...&limit=10&gl=us
x-api-key: sk_...
```

Also: Searlo only returns `{ items: [{ title, link, snippet, domain }] }` — **no Knowledge Panel / entity / infobox / answer-box objects**. The `extractSearloKnowledge` walker we shipped will always return null against the real response. Only `extractSearloSnippets` (regex over snippets) and `extractSearloSocials` (URL bucketing) will ever fire.

### Bug 2 — Wikipedia infobox parser silently produced nothing for Ron Paul
Ron Paul's Wikipedia infobox clearly has `Spouse Carol Paul (m. 1957)` and `Children 5, including Rand`, yet the `Bio source map:` log for that run shows zero `wiki-infobox` contributions. Two likely causes in the current regex:
- The row regex `<tr…>[\s\S]*?<th…>(…)</th>[\s\S]*?<td…>(…)</td>` is greedy across nested tables that Wikipedia inserts inside infobox cells (e.g. the "Personal details" sub-table for politicians). The first `<th>` it captures is from the wrapping table, not a real label row.
- `section=0` of `Ron_Paul` returns the lead section *with* the infobox, but the politician infobox uses `class="infobox vcard"` plus a nested `infobox-data` structure where `<th>` and `<td>` live inside `<tr class="infobox-data">`. Our row scan misses those.

## Fix plan (one file: `supabase/functions/generate-post/index.ts`)

1. **Searlo helper — rewrite to the documented API**
   - URL: `https://api.searlo.tech/api/v1/search/web`
   - Header: `x-api-key: <SEARLO_API_KEY>` (drop the Bearer header)
   - Params: `q`, `limit=10`, `gl=us`, `safe=off`
   - Keep the 8s timeout, 3-call cap, gracefully return null on non-200.

2. **Drop / neuter `extractSearloKnowledge`** (no KP in response). Make `extractSearloSnippets` the primary path: concat top 10 `items[].snippet` + `items[].title`, then run the existing prose-extraction regexes for `spouse`, `children`, `parents`, `height`, plus `nationality` and `occupation`. Add explicit patterns:
   - `Spouse(?:\(s\))?\s*[:\-]?\s*([A-Z][^.;\n]{2,80})`
   - `(?:wife|husband)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,3})`
   - `parents?\s+(?:are|were|include)\s+([^.;\n]{4,120})`
   - `height\s*[:\-]?\s*(\d['′]\s*\d{1,2}(?:["″])?|\d{2,3}\s*cm)`

3. **`extractSearloSocials` — rename `link`→`link` (already correct), but iterate `items[]` (not `organic[]`)**, plus scan snippet bodies for embedded `instagram.com/<handle>`, `x.com/<handle>`, `facebook.com/<handle>`, `youtube.com/(@|channel/|user/)<handle>`, `tiktok.com/@<handle>`. Reuse `normalizeSocialUrl` and reserved-handle filter.

4. **Wikipedia infobox parser — make it robust**
   - Switch from the `<tr>…<th>…<td>…</tr>` regex to a two-pass DOM-ish scan: find every `<tr…>…</tr>` block first, then inside each block extract the *first* top-level `<th>` and `<td>` (counting tag depth so nested tables don't break the match).
   - Accept both `<th scope="row">` and `<th class="infobox-label">` variants.
   - Strip nested `<style data-mw-deduplicate=…>` blobs (Wikipedia injects them inside cells).
   - For `Spouse(s)` keep parenthetical marriage info (`Carol Paul (m. 1957)`); only strip footnote `<sup>` refs.
   - Add label aliases: `partner`, `domestic partner`, `relatives`, `family`.
   - Log a sample of unmatched labels at debug level so future "Unknown" cases are diagnosable.

5. **Cascade ordering** — keep current order (Google → Bing+DDG+Wikipedia+Infobox in parallel → Searlo). After fix, the Searlo socials query (`name instagram twitter facebook youtube tiktok`) will actually return useful URLs for figures like Chuck D where Wikidata socials are missing.

6. **Logging** — keep `Bio source map:` line; add a one-liner `Searlo: items=N, snippetChars=K` so we can confirm Searlo is alive without leaking content.

## Validation plan (after deploy)

- Regenerate `ron-paul-net-worth` with `skip_duplicate_check=true`. Expected: Spouse = "Carol Paul (m. 1957)", Parents populated from infobox, Height = "5'11" (180 cm)" via Searlo snippets if absent from Wikipedia. `Bio source map:` should now show `wiki-infobox` for spouse/parents.
- Regenerate a figure with no Wikipedia article (e.g. a niche YouTuber) → verify `searlo-snippets` and `searlo-socials` show up in source map and no 404 logs remain.
- Confirm zero Searlo 404s in logs over the next 10 generations.

## Out of scope

- No template, prompt, DB, UI, bulk-generate, Listicle, Recipe, or Info List changes.
- No new providers; no Perplexity quota changes.
- Not republishing existing posts — you'll regenerate the two test posts manually to validate.
