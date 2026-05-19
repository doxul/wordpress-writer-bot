## Why these posts have 7 products

Listicle generation in `supabase/functions/generate-post/index.ts` builds 10 products in three stages:

1. **Amazon candidate pool** (line 5417–5437): runs query variants in waves of 2, 30 results each, **stops as soon as `pool.length >= itemCount * 2` (=20)**. For niche topics like *dual voltage hair dryer*, *hair mousse for volume*, *hair ties for thin hair*, the relevance filter prunes aggressively, so the pool often barely clears 20.
2. **Valid filter** (line 5454–5457): keeps only items with image + `/dp/` URL, takes the top `itemCount` as final, and reserves only **5 spares**.
3. **Batched AI description step** (line 5476): if the model "skips" some products (truncated output, missing fields, etc.), those slots get refilled from the **5-item spare pool** (line 5486–5518). If skips > spares OR if the validCandidates list had fewer than 10 to begin with, the post ships with 7–9 cards instead of 10 (`Rendering fewer cards instead of placeholders` warning at line 5460).

So the 7/10 outcome happens when either the relevance-filtered pool is thin, or batched generation skips ≥3 slots and the 5 spares can't cover all of them.

## Fix plan (edge function only — no template/layout changes)

**File:** `supabase/functions/generate-post/index.ts`

### 1. Larger candidate pool and always exhaust variants when short
- Change `targetPool` from `itemCount * 2` to `itemCount * 4` (line 5417), so we keep fetching variants until we have ~40 unique relevant candidates.
- Keep the early-exit but raise the threshold accordingly, so niche topics that under-deliver get all 4 query variants run.

### 2. Bigger spare buffer
- Change spare pool from `+5` to `+10` items (lines 5454–5457). Keep `finalProducts = validCandidates.slice(0, itemCount)` unchanged; just widen the reserve.

### 3. Last-ditch Amazon refill round
- After the batched step + first spare refill (after line 5518), if `keptResults.length < itemCount`, run one extra `searchAmazonTopResults` call with the broadest/simplest query variant (or the original topic) to fetch fresh ASINs, dedupe against already-used ASINs, and run the per-product AI fill (`generateProductContentCombined`) to plug remaining slots. Cap this extra round to one Amazon call to stay under the 50s edge function budget.

### 4. Slightly more tolerant relevance filter for thin pools
- In `filterRelevantProducts` (around line 311), when `kept.length < itemCount * 2`, already falls back to hard-reject-only. Lower the `minKeep` floor from `Math.max(5, ...)` to `Math.max(itemCount, ...)` so we never strip below 10 candidates when the pool is small to begin with.

### 5. Observability
- Add a single warn log when the final post ships with `< itemCount` cards including: pool size, validCandidates size, skipped slots, spares used, refill round used (yes/no). Makes future short-counts diagnosable from `generate-post` logs.

### Out of scope
- Listicle template layout/structure/prompts (locked per project rules).
- Republish behavior — once these fixes land, you can republish the 3 short posts to backfill them.

### Expected outcome
Niche topics like "dual voltage hair dryer" reliably produce 10 products. Worst-case fallback path costs one extra Amazon call + up to 3 per-product AI calls, well within the 50s budget.
