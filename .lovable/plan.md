# Lower Listicle 2027 minimum to 5 products

## Steps
1. Pause the QTPie bulk jobs that are queued, letting the group already running finish its current batch so no paid AI results are lost.
2. Change the minimum from 11 to 5 products: a post with 5 or more good products is published; 4 or fewer is still skipped.
3. Update the existing test (5 accepted, 4 rejected, 30 accepted) and run it.
4. Publish the updated generator.
5. Requeue the topics skipped so far for too few products as a retry group.
6. Resume the paused jobs so every remaining group uses the new rule.
7. Report progress: posts done, skips requeued, and what remains.

## Technical details
- `supabase/functions/generate-post/listicle-economy.ts`: `L27_MIN_PRODUCTS = 5` (used by `l27MinOk` and `index.ts` line ~15617).
- Update `listicle-economy` tests and the "min 11 products" note in `generate-post/AGENTS.md` and project knowledge.
- Deploy `generate-post` (and `bulk-generate` if it imports the constant).
- Pause/resume via `bulk_jobs` status, keeping the `start_next_queued_bulk_job` chaining; failed "insufficient products" topics are reset to pending in a new retry job.
- Only Listicle 2027 changes; other templates keep their own minimums.
