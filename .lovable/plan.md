

## Investigation Results

### Issue 1: 75 topics processed but only ~39 WordPress articles

The database confirms:
- `current_index`: 75 (75 topics scanned)
- `completed_posts`: 39 entries (all published/scheduled, **0 skipped**)
- `failed_posts`: 0
- WordPress posts in DB: 48

**36 topics are unaccounted for.** The root cause is in the timeout logic during the generation phase (line 965-984 of `bulk-generate/index.ts`). When a timeout occurs mid-generation:

1. A batch of 15 topics is scanned for duplicates
2. Say 0 are duplicates, so all 15 need generating
3. Generation happens in sub-batches of 3 — after generating 2 sub-batches (6 topics), the timeout fires
4. `current_index` is saved as `scanEnd` (the end of the 15-topic scan batch)
5. **The remaining 9 ungenerated topics are permanently skipped** — they're not in `completed_posts`, not in `failed_posts`, and the restart begins at index 75, past them

The comment in the code says "ungenerated topics will be re-scanned on restart" but this is **wrong** — the index advances past them.

**Fix:** When timeout occurs during generation, save `current_index` at `scanIndex + genStart` (the actual generation progress point within the scan batch), not `scanEnd`. The already-scanned duplicates in this batch will be re-scanned on restart, but the deduplication guard prevents double-counting.

### Issue 2: Completed/skipped/failed counters showing 0

The realtime subscription is configured and the table is in the `supabase_realtime` publication. However, the counters always show 0 because of **Supabase Realtime's payload size limit**. As the `completed_posts` JSONB column grows with each processed topic, the WAL record eventually exceeds the broadcast limit, causing updates to be silently dropped. Even smaller payloads may be affected by throttling.

**Fix:** Add a polling interval as a fallback alongside the realtime subscription. Every 10-15 seconds, re-fetch active jobs from the database to ensure the UI stays updated regardless of realtime delivery.

### Implementation Plan

1. **Fix the timeout index saving in `bulk-generate` edge function**
   - In the generation-phase timeout block (around line 969), change `current_index: scanEnd` to `current_index: scanIndex + genStart` so ungenerated topics are retried on restart
   - Keep the deduplication guard to prevent double-counting skipped topics

2. **Add polling fallback to BulkGenerator UI**
   - Add a `setInterval` (every 10 seconds) inside the `useEffect` that fetches active jobs, running alongside the realtime subscription
   - Clear the interval on unmount
   - This ensures counters update even when realtime payloads are dropped

