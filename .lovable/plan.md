## Problem

On `/best-amazon-jewelry-for-indie-outfits/`, products #6 and #7 are coloring books — completely off-topic. Root cause is in `supabase/functions/generate-post/index.ts`:

1. `searchAmazonTopResults` calls `searchAmazon(...)` with `SearchIndex: 'All'`. Amazon's PA-API returns mixed-category results, so jewelry queries can surface books, toys, kitchenware, etc.
2. There is **no relevance filter** on returned items — every product Amazon returns is treated as a valid candidate, and the AI later writes a "description" for whatever it gets, so a coloring book becomes "indie jewelry".

## Goal

Keep listicle products tightly on-topic by (a) telling Amazon which category to search in, and (b) dropping any returned product whose title clearly doesn't match the topic.

## Plan

### 1. Pick an Amazon `SearchIndex` per topic

Add a small helper `pickSearchIndex(topic)` in `generate-post/index.ts`. Two-tier:

- **Heuristic map** (fast, free, no AI call) — keyword → SearchIndex:
  - jewelry, necklace, ring, earring, bracelet → `Jewelry`
  - clothing, outfit, dress, shirt, jacket, shoes, sneaker, bag, handbag, accessory → `Fashion`
  - makeup, skincare, perfume, beauty, cosmetic → `Beauty`
  - book, novel, journal, planner → `Books`
  - toy, game, puzzle, lego → `ToysAndGames`
  - kitchen, cookware, mug, knife, blender → `HomeAndKitchen`
  - phone, laptop, headphone, gadget, electronic → `Electronics`
  - tool, drill, hardware → `ToolsAndHomeImprovement`
  - pet, dog, cat → `PetSupplies`
  - sport, fitness, yoga, gym, running → `SportsAndOutdoors`
  - garden, plant, outdoor → `Garden`
  - default → `All` (current behavior preserved when nothing matches)
- Runs against the lowercased topic plus the refined query, returns the first hit.

### 2. Pass the chosen index through

- `searchAmazonTopResults(topic, targetCount, customTag)` accepts an optional `searchIndex` (defaults to `'All'`, so other callers are unaffected).
- The listicle generation code (line ~4947) computes `searchIndex = pickSearchIndex(topic + ' ' + refinedQuery)` and passes it in.
- Existing pagination, throttling, and dedupe are untouched.

### 3. Relevance filter on titles

Add `filterRelevantProducts(products, topic)`:

- Extract topic "key tokens" (lowercased, ≥4 chars, stopwords removed). Add a small synonym map (e.g. `jewelry` → also accept `necklace|ring|earring|bracelet|pendant|charm`; `outfit` → also accept `clothing|apparel|dress|jacket|shirt`).
- A product passes if its title or any feature line contains **at least one** key token / synonym.
- A product is hard-rejected if its title contains an obvious off-category word for the chosen SearchIndex (e.g. `coloring book`, `puzzle`, `toy`, `figurine`, `sticker pack` when index is Jewelry/Fashion/Beauty).
- Apply right after `searchAmazonTopResults` returns, before dedupe / final selection.

### 4. Make sure we still get N products

- Bump the initial pull from 50 → 50 unchanged, but now after the relevance filter we may have fewer than `itemCount`. The existing "fallback fill with placeholders" path at line ~4925 already handles shortfalls; that's fine.
- If the filter is too aggressive (kept < itemCount/2), log a warning and fall back to the unfiltered list rather than producing a near-empty article.

## Files touched

- `supabase/functions/generate-post/index.ts` — add `pickSearchIndex`, `filterRelevantProducts`, thread `searchIndex` through `searchAmazonTopResults`, apply filter at the listicle call site.

## Out of scope

- No template / prompt / layout changes (templates remain locked).
- No DB schema changes.
- No changes to `amazon-search` standalone function (only the in-function copy used by the listicle pipeline).
- Other templates untouched.

## Notes

- The standalone `supabase/functions/amazon-search/index.ts` is only used by the topic-discovery UI, not by listicle publishing. Leaving it alone for now; if you also want the topic-discovery search to respect categories, say the word and I'll mirror the change there.
