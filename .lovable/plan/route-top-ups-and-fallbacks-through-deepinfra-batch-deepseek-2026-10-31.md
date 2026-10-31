# Route top-ups and fallbacks through DeepInfra Batch (DeepSeek V4 Flash at batch rate)

## Why it called direct DeepSeek
- When the backup step was added, it was set to reuse the app's normal DeepSeek writer, which always talks to your own DeepSeek account (`api.deepseek.com`).
- The short-conclusion and missing-FAQ top-ups happen while each post is being put together. They run straight away inside that step, so they also used that same normal DeepSeek writer.
- Batch requests take minutes to hours to come back, so the original design picked an instant call. That is why they ran at the direct live rate, and why they failed once that account ran out of money.

## What changes
1. **No more instant top-up calls during a DeepInfra batch run.** If a post's batch result is unreadable, or its conclusion or FAQ comes back short, that post is held back and marked "needs repair". It is not published half-finished and does not fail.
2. **One repair batch per window.** When the main batch has been processed, every held-back post goes into a single follow-up DeepInfra batch using DeepSeek V4 Flash at the batch rate:
   - Unreadable output: the full recipe is regenerated (the same prompt as the normal DeepSeek-only batch).
   - Short conclusion or FAQ: only the missing part is requested.
3. **Publish after the repair.** When the repair batch comes back, those posts go through the same publishing path as all the others. If a post still isn't usable after the repair batch, it's marked failed with a clear reason. It is never sent to direct DeepSeek.
4. **Safety:** the repair batch reuses the existing rule of one open batch per window, so you are never charged twice for the same batch. Pause and cap still work: a paused job publishes what it already has and requests nothing new.
5. **Cost tracking:** repair-batch tokens are logged as their own line ("DeepSeek repair batch") in the cost breakdown.
6. **Retry the 243 failed Holly's Sweets posts** through one repair batch, so they don't need any DeepSeek account balance.

## Trade-off
Held-back posts publish later, after one more batch round (usually under an hour, sometimes a few hours). The rest of the run publishes as normal.

## Technical details
- `generate-post`: when `precomputed` is set and the flag `noLiveTopup` is on, it skips the inline `api.deepseek.com` top-up and returns `{ needsRepair: { kind: 'full' | 'conclusion' | 'faq' } }`.
- `bulk-generate`: a new `repairing` phase after `assembling`. It collects the repair rows in `mistral_batch_topics` (`repair_kind`), builds a JSONL file, submits it through the existing DeepInfra batch helpers plus `batch-window.ts`, polls it, then re-assembles with the merged `precomputed`.
- Replace the routing helper (`liveFallback` → normal DeepSeek) with a tested helper that returns `repair-batch`. Update the tests so a DeepInfra run can never reach `api.deepseek.com`.
- Update the AGENTS rule and the DeepInfra fallback memory, which currently say "retry unusable results with normal DeepSeek", to say repair goes through a DeepInfra batch.
