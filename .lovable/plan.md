# At a Glance — Fix flow and reorder cascade so no row is ever Unknown

## Current cascade order (in `supabase/functions/generate-post/index.ts`, lines ~4440–5050)

1. Google Knowledge Panel scrape — free
2. Bing HTML scrape — free
3. DuckDuckGo HTML scrape — free
4. **Searlo web search snippet fallback — paid** ← currently here
5. Wikipedia infobox + Wikidata claims — free
6. Field-by-field regex fallbacks — free

## New cascade order (Searlo becomes the last resort)

1. Google Knowledge Panel scrape — free
2. Bing HTML scrape — free
3. DuckDuckGo HTML scrape — free
4. Wikipedia infobox + Wikidata claims — free
5. Field-by-field regex fallbacks over already-fetched HTML — free
6. **Searlo web search snippet fallback — paid** ← moved here, only runs if a row is still Unknown
7. Final formatter (see Section A below) — guarantees no blank cells

This way Searlo is only billed for the rows the free sources couldn't fill, and the table is always populated.

## Why each row is wrong on `/tom-cruise-net-worth-22/`

1. **Net Worth — "$600 Million" instead of "$600 Million (Estimated)"** — row never appends "(Estimated)".
2. **Full Name — "Tom Cruise" not "Thomas Cruise Mapother IV"** — when `bioData.fullName` is Unknown the renderer silently falls back to the topic. Wikipedia infobox label is "Born" (not "Full name"), and our extractor at line 4637 only matches an explicit `Full name:` label.
3. **Date of Birth — no "(age 63 years)"** — no age computation anywhere.
4. **Birth Place — single token like "Syracuse"** — country-append helper at 7122 adds a country but nothing expands a single city into "City, State, Country".
5. **Spouse — names with no marriage dates** — Wikidata stores the years as P580/P582 qualifiers on the P26 spouse claim; Wikipedia renders them as `<small>(m. YYYY–YYYY)</small>` spans. We `stripHtml` before parsing, so the spans are discarded, and the Wikidata fetcher never asks for the qualifiers.
6. **Children & Parents — "Unknown"** — the Wikidata path only reads P569/P19/P27. It does not request **P22 (father), P25 (mother), P40 (child), P1477 (birth name)**. When Google KP is blocked, family rows collapse to Unknown even though Wikidata has them for free.

## The fix (one file, no schema changes)

Edit only `supabase/functions/generate-post/index.ts`. Every template and prompt stays locked.

### A. Format the glance values (lines ~7188–7200, plus small helpers above)

1. **Net Worth row**: append `" (Estimated)"` to `headingFigure` (skip if it already contains "estimated" or is `Unknown`).
2. **Date of Birth row**: add `computeAge(birthDate)` helper. If `birthDate` parses to a real date, render `"July 3, 1962 (age 63 years)"` using current UTC date. Skip if year-only.
3. **Full Name row**: stop silently falling back to the topic. Only fall back to the cleaned topic if Wikipedia / Wikidata `P1477` / Searlo all fail.
4. **Birth Place row**: new `enrichBirthPlace(bp)` helper — expand single-token cities into `"<City>, <State/Region>, <Country>"` using the Wikipedia infobox `birthPlace` href plus a small city→state/country gap map.
5. **Spouse row**: new `formatSpouseWithDates(spouseRaw, marriages[])` helper — render `"Name (m. YYYY–YYYY), Name (m. YYYY–present)"` using the marriage map collected in Section B.

### B. Free cascade additions (Wikidata + Wikipedia infobox spans, around lines 4549–5050)

6. **Wikidata expansion** — in the existing Wikidata fetcher, additionally request claims:
   - `P26` spouse with qualifiers P580 (start) / P582 (end) → build `marriages: { name, start, end }[]`
   - `P22` father, `P25` mother → join into `parents`
   - `P40` child → join into `children`
   - `P1477` birth name → seed `fullName`
   Batch-resolve entity labels with one extra `wbgetentities` call.
7. **Wikipedia infobox spouse spans** — before `stripHtml`, capture each `(m. YYYY[–YYYY|–present])` span next to spouse names and merge into the same `marriages` array. Same scan adds parents/children names from the infobox's `Parent(s)` / `Children` labels.

### C. Reorder Searlo to step 6 (move + post-cascade gap-filler)

8. Remove the current "Searlo runs after DDG" call site so steps 1–5 are now Google KP → Bing → DDG → Wikipedia/Wikidata → regex.
9. Add a **gap-filling Searlo pass** after step 5: iterate over the fields that are still `Unknown` (`fullName`, `birthDate`, `birthPlace`, `nationality`, `height`, `profession`, `spouse`, `children`, `parents`, `gender`), and for each one run a single targeted Searlo query (`"<glanceName> <field label>"`), parse the snippets with the same field regexes used in step 5, and fill the row. Skip the field if Searlo also returns nothing.
10. Run all Searlo gap calls in parallel via `Promise.all` to stay within the 50-second edge limit.
11. After Searlo, run one final guarantee pass: for the few rows that are *still* Unknown after every source (rare), substitute a safe neutral phrase (e.g. "Not publicly disclosed") so the table is never blank. Net Worth keeps the existing `$500k – $1 Million` fallback rule for unknown people.

### D. Logging
Add one `console.log` per field recording the final source (`KP / Bing / DDG / Wiki / Wikidata / Searlo / fallback`) so future Unknown cases for famous people are diagnosable from function logs alone.

## Out of scope (intentionally)
- Template HTML, prompts, theme color, image flow, net-worth figure derivation logic — unchanged.
- No new DB columns. `bioData` already carries `spouse / children / parents` as strings; `marriages` is transient and only consumed by the glance renderer.
- No new paid integrations beyond the existing Searlo key — Searlo just moves position and is called per-missing-field instead of upfront.

## Verification after build mode
1. Regenerate the Tom Cruise post and confirm every row matches the Google-style format in your screenshot.
2. Regenerate a less-famous celebrity where Google KP is typically blocked, to confirm Wikidata + Searlo fallback fully populates Children/Parents.
3. Re-check the existing fixed posts (Mamoudou Athie, Pepi Sonuga) are unaffected.
4. Check function logs and confirm Searlo only fires for fields that remained Unknown after free sources.
