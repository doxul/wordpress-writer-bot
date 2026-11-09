# 3-best-products listicle: Llama-only on DeepInfra + top picks by ratings

## 1. Llama 3.1 8B writes everything (DeepInfra)
- On the Bulk page, picking the "Listicle Template with 3 Best Products" with DeepInfra shows and submits **Llama 3.1 8B (all steps)** instead of the Llama + Mistral mix.
- Every step (Amazon search phrase, intro, product titles/descriptions, pros/cons, missing-pros/cons rewrite, repairs) uses Llama 3.1 8B — same as the 10-post test you approved.
- Recipes keep their Llama + Mistral hybrid; other templates unchanged.

## 2. Top 3 picks = best-rated on Amazon among the 10
- Ask Amazon for each product's star rating and review count along with the existing details.
- Rank the 10 products by a score that rewards both high stars and many reviews (so a 5.0 with 3 reviews doesn't beat a 4.7 with 12,000). Price no longer matters.
- Layout stays the same: the #1 ranked product sits in the middle as "Best Overall", #2 as "Editor's Pick", #3 as "Also Good".
- If Amazon doesn't return ratings for some products, those rank below rated ones; if none have ratings, fall back to Amazon's own result order (its most relevant/popular first), not price.

## 3. Verify
- Make 3 private test posts on browensgifts.com and report, for each, the 3 chosen products with their stars and review counts, and confirm only Llama was used.

## Technical details
- `generate-post/listicle-models.ts`: DeepInfra listicle_top3 defaults to Llama-only; tests updated.
- `src/lib/bulkModelSelection.ts` (+test): `listicle_top3` + deepinfra resolves to `llama-only`; recipe stays hybrid. `BulkGenerator.tsx` label.
- `searchAmazon` in `generate-post/index.ts`: add `CustomerReviews.Count` and `CustomerReviews.StarRating` resources; carry `rating`/`reviewCount` on products/cards.
- `listicle-top3.ts`: replace `pickTop3ByPrice` with tested `pickTop3ByReviews` (score = stars weighted by log of review count; unrated last; all-unrated → original order), keeping the [2nd, 1st, 3rd] arrangement.
- Update AGENTS.md rule for listicle models; existing posts untouched; locked templates untouched.
