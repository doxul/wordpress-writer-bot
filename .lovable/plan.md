# Fix shorter DeepInfra batch articles

## What's causing it
Your normal DeepSeek run writes each post in 4 separate requests: intro, recipe card, FAQ and conclusion. Each request gets the model's full attention and plenty of room to write.

The DeepInfra batch put all 4 into a single request and asked for one combined answer. In that setup the model squeezes every section down. The numbers:
- DeepInfra batch posts: about 1,090 words of output on average (1,616 at most)
- Normal DeepSeek posts: about 5,100 on average

That's why the intro, the recipe steps, the FAQ and the conclusion all came out shorter. Same model, same prompts, just bundled together. That bundling also caused the 2 empty articles.

## The fix
1. Send 4 separate requests per topic in the DeepInfra batch, one per section, using the exact wording and length limits of the normal DeepSeek run. Each post then gets the same treatment as a live run, just at the cheaper batch price.
2. Put the 4 answers back together and build the post exactly as now (food photo, recipe card, buttons, blocks).
3. If any section comes back empty or broken, rewrite just that section live with DeepSeek so no post fails.
4. Test first: run 5 topics, compare their length with a normal DeepSeek post, and show you the numbers before any larger run.

## Cost
Longer articles use more output, so the cost goes back to the original estimate: about $10.80 per 10,000 recipes (about $0.54 per 500), instead of the $0.11 this shorter batch cost.

## About the 500 already posted
The run is still going: 270 of the 500 are on WordPress so far (269 scheduled, 1 published). 5 were skipped as duplicates and 7 failed. The other 222 are still to come, about 1 every few seconds.

Optionally, I can pause it, regenerate the remaining unpublished topics with the fixed method, and rewrite the short posts that are already live (about $0.54). I'll only do this if you approve.

## Technical details
- `bulk-generate/index.ts`: replace `buildDeepinfraRecipeRequest` (one combined JSON prompt with max_tokens 4000) with 4 lines per topic (`<id>-intro`, `-recipe`, `-faq`, `-conclusion`). Each line uses the same system prompts, filled template prompts, and max_tokens/json mode as the live DeepSeek path in `generate-post`. Gather the 4 outputs per topic into `precomputed`.
- Keep `precomputed` handling in `generate-post` unchanged, but treat a missing or too-short section as absent so the existing live fallback fills it in.
