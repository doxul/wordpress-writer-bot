# Retry all past failed posts on 5 recipe sites

## What was found
The failure lists from past bulk runs show about 1,065 failed topics:
- Hollys Sweets and Eats: 357 (3 runs)
- Main Street Ingredients: 446 (1 run, still running)
- Sweet Stuff Candy: 194 (1 run)
- Sealbeachfoodtours: 38 (3 runs)
- My Good Recipes: 30 (2 runs)

The main reasons were "still unusable after the DeepSeek repair batch" and old "insufficient balance" errors from direct DeepSeek.

## Approach
Each bulk run publishes to one site. So I'll start the retries together, one retry run per site, from one action. Every post goes only to its own site.

1. **Collect the failures** from every past run on each site and remove repeats.
2. **Drop the ones already done.** Skip any topic that is now live on that site, or that a later run or retry already published. This avoids duplicates on WordPress.
3. **Start the retry runs** with the current setup: DeepInfra batch, recipe hybrid (Llama plus DeepSeek V4 Flash 0731), the same template and normal publishing with photos. No direct DeepSeek calls.
4. **Main Street Ingredients waits.** Its current run is still going, so I'll queue its retry only after that run ends. That way its remaining topics and the retry don't overlap.
5. **Report back** for each site: how many were retried, published, skipped as duplicates and still failed, plus the cost.

## Notes
- Templates and prompts stay unchanged.
- Expected cost is tiny: about 1,000 posts at about $0.0003 each, roughly $0.30.
- Topics that fail again are listed as failed, not retried without end.
