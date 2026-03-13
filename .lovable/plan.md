

## Speed Up Duplicate Checking in Bulk Generation

### Problem
The duplicate check processes topics in the same small batches of 3 (tied to `PARALLEL_BATCH_SIZE`). Each batch makes 3 individual WordPress API calls, taking ~14 seconds per batch. With thousands of already-published topics, this crawls — the job is at index 2439/9987 and most topics are being skipped as duplicates.

### Solution
Decouple the duplicate-check batch size from the generation batch size. Check **15-20 topics** for duplicates in one parallel burst, then only generate the non-duplicates in batches of 3.

### Changes in `supabase/functions/bulk-generate/index.ts`

1. **Add a new constant** `DUPLICATE_CHECK_BATCH_SIZE = 15` — separate from `PARALLEL_BATCH_SIZE` (3)

2. **Restructure the main processing loop:**
   - Instead of the current flow (grab 3 topics → check duplicates → generate), use a two-phase approach:
   - **Phase 1 (Duplicate Scan):** Take next 15 topics, run all WordPress duplicate checks in parallel, filter out duplicates, update `current_index` for skipped ones
   - **Phase 2 (Generate):** Take the remaining non-duplicate topics and process them in batches of 3 as before
   - This means duplicate-heavy regions skip 15 topics per cycle (~14s) instead of 3 topics per cycle (~14s) — a **5x speedup** when most topics are duplicates

3. **Add fast-skip optimization:** When an entire duplicate-check batch (all 15) are duplicates, immediately grab the next 15 without checking time limits — this allows burning through hundreds of duplicate topics per invocation instead of just ~18

### No database changes needed. Redeploy the edge function only.

