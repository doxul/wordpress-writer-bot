# Fix false timeout failures and resume Main Street Ingredients

## What happens today
When a saved, paid recipe is being published and the database or WordPress briefly times out, the run records it as a permanent failure and marks the paid row as finished. That recipe is never retried, even though the paid article is still saved.

## Fix (applies to every future batch run)
1. Classify assembly/publish errors: temporary ones (database statement timeout, connection reset, WordPress 5xx/timeout, rate limit) versus real ones (unusable content, duplicate).
2. Temporary errors: keep the paid row in "returned" state with an attempt counter, do not add it to failures, and retry on the next worker pass. After 3 temporary attempts, fail visibly.
3. Real errors behave as now.
4. Add tests for the classifier and the retry limit.

## Resume Main Street Ingredients
1. Find the 5 failed entries whose error is a timeout, remove them from the failure list, and set their paid rows back to "returned" (no new DeepInfra spend).
2. Resume the job so it publishes the 776 ready recipes plus those 5, then continues the repair batch and remaining topics.
3. Check Sweet Stuff Candy for the same timeout failures and clear them the same way.
4. Watch until publish counts rise and report.

## Technical details
- New helper `bulk-generate/assembly-retry.ts` (tested) with `isTransientAssemblyError(msg)` and `nextAssemblyAction(attempts, msg)`.
- In `assembleRows` (index.ts ~2207-2230): on transient error, update row `{status:'returned', assemble_attempts+1, error}` instead of `assembled`; skip `failedPosts.push`.
- Migration: add `assemble_attempts int default 0` to `mistral_batch_topics`.
- Record the rule in `AGENTS.md`.
