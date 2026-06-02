# Fix three "At a Glance" data bugs for Net Worth posts

Live example: https://www.cinenetworth.com/jackie-chan-net-worth-22/ shows
- **Net Worth: $1 million** (Jackie Chan is widely reported in the hundreds of millions)
- **Full Name: 陳港生** (Chinese characters instead of English)
- **Birth Place: Victoria Peak, Australia** (the article body correctly says Victoria Peak, Hong Kong)

All three bugs come from `supabase/functions/generate-post/index.ts`. No DB, template, or publish-flow changes.

## 1. Net worth defaults to "$1 million" for famous people

**Cause.** In the heading pipeline (~line 4400), when `extractNetWorthFromTopic` (focused Searlo + median sanity check) returns nothing, we fall back to `generateWithSearlo(filledHeading)` — a generic AI call that, when snippets are thin, hallucinates a placeholder figure like "$1 million" instead of returning empty. Because the figure is non-empty and not "Unknown", the `isUnknownNetWorth` branch (line 4423) never triggers and the bad number propagates everywhere (heading box, at-a-glance, intro narrative).

**Fix.**
- After the fallback `generateWithSearlo` call, add a suspicion check: if the parsed USD value is ≤ $5,000,000 AND the focused extractor in step 1 produced **fewer than 2 candidates** OR the figure equals a known generic default (`$1 million`, `$1 Million`, `$1M`, exact `1000000`), treat the result as unreliable and discard it.
- When discarded, run one more focused Searlo pass with stronger source bias (append `site:celebritynetworth.com OR site:wealthypersons.com OR site:forbes.com OR site:wikipedia.org OR site:idolnetworth.com` and `"<topic>" net worth 2025`), take the median again, and require at least 2 on-subject candidates before accepting.
- If still nothing, set `isUnknownNetWorth = true` and use `UNKNOWN_NET_WORTH_RANGE` (existing behaviour).
- Log every rejection with topic + reason for debugging.

This avoids only changing behavior for the unreliable cases — high-confidence small figures (e.g. micro-influencers with real ~$1M evidence) still pass because they have ≥2 corroborating candidates.

## 2. Full Name renders in non-Latin script

**Cause.** Around line 5292, Wikidata's `P1477` (birth name) is preferred over the English page label. For subjects whose legal birth name is recorded in their native script (Jackie Chan = 陳港生 in Traditional Chinese, many K-pop/J-pop/Bollywood subjects too), `P1477` returns the non-Latin string and we write it straight into `out.fullName`. Downstream sources never overwrite it because `fullName` is now "set".

**Fix.**
- Add a `containsNonLatin(s)` helper: `/[^\u0000-\u024F\u1E00-\u1EFF\s.,'\-]/` test (allows extended Latin + diacritics, rejects CJK/Cyrillic/Arabic/Devanagari/etc.).
- When `P1477` returns non-Latin, **do not** write it to `out.fullName`. Instead:
  1. Prefer the Wikidata English page label (already fetched as `name`).
  2. Then prefer Wikipedia infobox `birth_name` (parsed later in the cascade at line ~6094) — only if Latin.
  3. Then IMDb / FamousBirthdays fullName (which are already English).
- Also apply the same Latin-script guard at every later assignment of `out.fullName` (JSON-LD line 4960, schema.org line ~5037, AI-merge line ~6476): if a candidate is non-Latin AND the current value is Latin, keep the current value.
- If after the full cascade the only available fullName is non-Latin, fall back to the topic-derived English name (`titleCaseName(stripTopicSuffixes(topic))`) rather than emitting the non-Latin string.

## 3. Birth Place shows wrong country

**Cause.** The article body (AI-generated from Wikipedia/Searlo text) correctly says "Victoria Peak, Hong Kong", but the At-a-Glance table comes from the Wikidata enrichment block (lines 5340–5380): we take `P19` → city Q-id, then fetch the city's `P131` (admin) and `P17` (country). For Jackie Chan this is producing "Victoria Peak, Australia", which means either (a) `P17` on the resolved city Q-id is genuinely returning the wrong country, or (b) a different "Victoria Peak" Q-id got picked when the Wikipedia → Wikidata lookup disambiguated. Either way, the enrichment blindly overwrites `out.birthPlace` (line 5375) with no sanity check against other sources.

**Fix.**
- Capture the Wikipedia-infobox `birth_place` value (already parsed around line 6094) **before** the Wikidata enrichment runs, into a local `wikipediaBirthPlaceHint` string.
- After Wikidata enrichment produces `finalParts.join(', ')`, run a country-consistency check:
  - Extract the country/region token from `wikipediaBirthPlaceHint` (last comma-separated chunk, or a regex against a known-country list including "Hong Kong", "Taiwan", "Macau", "UK", "USA", etc.).
  - If the hint country does **not** match the Wikidata-derived country (case-insensitive, with aliases: "Hong Kong" ≠ "Australia"), discard the enriched value and use `wikipediaBirthPlaceHint` instead.
  - Log the conflict: `Bio birthPlace conflict: wikidata="X" vs wikipedia="Y" → using wikipedia`.
- If no Wikipedia hint is available, keep current enrichment behaviour (no regression for celebrities where Wikipedia infobox is missing).
- Additionally, add a small alias map so "Hong Kong" / "British Hong Kong" / "Hong Kong, China" all normalize to "Hong Kong" for both the table and the comparison.

## Files touched

- `supabase/functions/generate-post/index.ts` — only this file.

## Verification

After deploy, regenerate "Jackie Chan Net Worth" and confirm:
- Net Worth shows a credible high figure (or "Unknown" range), not "$1 million".
- Full Name shows "Chan Kong-sang" / "Jackie Chan" (Latin), not "陳港生".
- Birth Place shows "Victoria Peak, Hong Kong" matching the article body.
- Spot-check 2–3 other recently generated celebrities (Tom Cruise, etc.) to confirm no regression in birthplace formatting or fullName.
