# Why Sweet Stuff Candy paused, and the fix

## What happened
- Paused at 20:55 UTC with 2,332 posts done (cursor at topic 2,250 of 6,927).
- One paid DeepInfra batch is still open (4,000 requests, all returned). It holds **886 paid, finished articles not yet published** (topics 1,236–3,619) plus 278 marked to retry.
- The worker moved on to the next group of topics (2,250 onward). That group only partly matches the open batch, so the safety check read it as "start a new batch and throw the old one away". An earlier paid batch was already lost that way, so the guard paused the run to protect your balance. Nothing was charged twice.

So the pause is a false alarm: the guard did its job, but the worker should have published the 886 finished articles first.

## Fix
1. **Publish what's already paid first.** Before starting a new batch, the worker publishes every finished result in any open batch, whatever its topic number, then closes that batch.
2. **Partial overlap means reuse, not discard.** If the next group of topics overlaps an open batch, the overlapping topics come from that batch, and only the new topics go into a fresh batch. An open batch that still has unpublished paid results is never marked as discarded.
3. **The guard stays.** If a real discard would still happen, the run keeps pausing as it does now.
4. **Resume Sweet Stuff Candy.** Clear the pause, publish the 886 saved articles, then send the 278 retries and later topics as normal. Apply the same check to Hollys Sweets and Main Street Ingredients.

## Technical details
- `bulk-generate/index.ts` `runBatchWindow`: before the supersede branch, drain `returned` rows from all open DI windows (reuse the recovery import/assembly path). Supersede only when the candidate has no `returned`/`submitted` rows.
- `batch-window.ts`: add tested helper `canCloseOpenWindow(statusCounts)`. Add a test case for the reuse decision with partial overlap.
- Run the batch-window/carry/pagination/recovery tests, deploy, set the job back to `running`, and watch for the published count to rise past 2,332.
