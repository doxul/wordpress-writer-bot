# Pause QTPie run, lower the product minimum to 10, then resume

## Goal
Stop new QTPie groups from starting after the current group finishes. Change Listicle 2027 so a post is published whenever it has more than 10 good products, instead of being skipped below 20. Then restart the waiting groups, plus the topics skipped so far, under the new rule.

## Steps
1. **Pause the queue now.** Change the 12 waiting groups from "Queued" to "Paused" so the automatic chain cannot start them. The group that is running now (in its repair batch) finishes as normal.
2. **Change the minimum.** Listicle 2027 posts need at least 11 good products (more than 10) instead of 20. Fewer than 11 still fails visibly. Posts still aim for 30 products and fill as many as Amazon gives. Other templates keep their current rules.
3. **Test the rule.** Add a small test: 11 products publishes, 10 is rejected, 30 is unchanged.
4. **Deploy** the post generator.
5. **Wait for the running group to finish**, then confirm it has settled.
6. **Requeue skipped topics.** Put every QTPie topic that was skipped for too few products in this run (about 20 so far) into one new private group at the end of the queue.
7. **Resume.** Set the paused groups back to "Queued" in their original order, then start the first one. Each later group starts on its own, as before.
8. **Report** that the queue is moving and how many skipped topics were requeued.

## Technical details
- Guard is at `supabase/functions/generate-post/index.ts` ~line 15617: `l27Saved ? Math.min(20, l27Saved.length) : ...`. Move the minimum into a tested helper (e.g. `l27MinProducts = 11`) in `listicle-economy.ts`. Apply it to both the prepare path (Amazon selection) and assemble, so prepare stops rejecting topics with 11–19 products.
- Also check `bulk-generate` and the prepare branch for any other 20-product rejection, and update the AGENTS.md rule "min 20" to "min 11".
- Pause: `update bulk_generation_jobs set status='paused' where status='pending' and current_activity='Queued'` for the 12 listed IDs. Resume: set them back to `pending`/`Queued`, and the `start_next_queued_bulk_job` trigger chains them. Kick off the first one by hand if the running job has already finished.
- Running job `4993c0d9` is left alone. Its skipped topics are picked up in step 6.
