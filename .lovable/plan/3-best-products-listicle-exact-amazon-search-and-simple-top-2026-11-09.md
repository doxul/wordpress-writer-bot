# 3-best-products listicle: exact Amazon search and simple top 3

Applies only to the "Listicle Template with 3 Best Products" (`listicle_top3`). The classic 10-product listicle and every other template stay unchanged.

## What is happening now
- The first Amazon search already uses the cleaned title, e.g. "gifts for grandpa who loves gardening".
- But 3 more searches get mixed in: an AI-rewritten phrase, the topic with "for" etc. removed ("gifts grandpa loves gardening"), and up to 3 AI-invented phrases (e.g. "gardening tools seniors"). Their results are pooled together, then the AI picks 10 from the mix — so Amazon's own best matches for the real phrase get diluted.
- The category is narrowed by keywords ("gardening" → Garden & Outdoor, "yoga" → Sports, "woodworking" → Tools). Amazon's "gifts for…" searches work best across all departments.
- After that, a second "highest customer reviews" search ranks the top 3 (it never matched anything).

## Changes
1. **One exact search phrase:** search Amazon only for the title minus "Best"/"Top 10"/years — "gifts for grandpa who loves gardening", "gifts for mom who loves yoga", "gifts for dad who loves woodworking". No AI-rewritten or invented phrases, no word stripping.
2. **All departments:** search in "All" instead of guessing a department.
3. **Keep Amazon's order:** the 10 products follow Amazon's result order (still skipping duplicates, unavailable items and items without photos). If fewer than 10 usable products come back, read more pages of the same phrase before anything else.
4. **Top 3 = Amazon's first 3:** the "Our Top 3 Picks" section uses products #1–#3 from that list. The extra "highest reviews" search is removed.
5. **Test:** re-run the 3 posts you named (gardening, yoga, woodworking) as new private posts and report the exact phrase sent to Amazon and the products returned.

## Technical details
- In `generate-post/index.ts` listicle flow, when `isListicleTop3`: `queryVariants = [cleanedKeyword]` (skip `refineAmazonSearchQuery` and the `amazon-query` variant AI call), `searchIndex = 'All'`, skip `selectUniqueProductsWithAI` reordering in favor of Amazon order after existing validity filters, and drop the `AvgCustomerReviews` block; top 3 = indices 0–2.
- Move the query/top-3 rules into tested helpers in `listicle-top3.ts` (`top3AmazonQuery(title)`, top-3 index pick) with tests asserting e.g. "Best Gifts For Mom Who Loves Yoga" → "gifts for mom who loves yoga".
- Update the AGENTS.md rule that currently says top 3 is ranked by stars × reviews.
