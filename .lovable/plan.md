

Looking at the logs, I can see exactly what's happening:

**The bug**: The job is processing topics 1-6, hitting a time limit at 65254ms ("Time/batch limit reached during generation"), then saving progress at **index 0** instead of advancing the index. On the next self-continue, it starts from index 0 again and reprocesses the same topics — creating duplicate WordPress posts.

Evidence from logs:
- First run: Processes topics 1-6, creates WP posts 117975-117980, then logs: `Time/batch limit reached during generation (65254ms). Saving at index 0 (scan batch start, duplicates already persisted)`
- Self-continue starts again at: `Job 061ad684...: Starting from index 0, total topics: 8`
- Second run: Processes topics 1-6 AGAIN, creates WP posts 117981-117983 — **duplicate posts on WordPress** for the same topics (Murphys Diesel Owner, Bishop Paul Lanier, Wrecker Rick, etc.)

The "Skipping duplicate completedPost" log only deduplicates within the in-memory `completed_posts` array — it does NOT prevent re-publishing to WordPress. The WordPress posts were already created in the first run but the job didn't save which topics finished before timing out, so they get re-generated and re-published.

**Root cause** in `supabase/functions/bulk-generate/index.ts`: when the time limit is hit mid-batch, the code saves `current_index = batchStartIndex` (the scan batch start) instead of advancing past the topics that already completed and published to WordPress within that batch.

## Plan

Single file: `supabase/functions/bulk-generate/index.ts`

### 1. Track per-topic completion within a batch
- As each topic finishes generating AND publishing to WordPress successfully, push it to `completed_posts` AND track its absolute index.
- Maintain a running `lastCompletedIndex` variable initialized from `batchStartIndex - 1`.

### 2. On time-limit save, advance the index correctly
- When the time/batch limit triggers mid-batch, save `current_index = lastCompletedIndex + 1` instead of `batchStartIndex`.
- This ensures the next self-continue resumes AFTER the topics already published to WordPress, not before them.

### 3. Defensive WordPress duplicate guard (safety net)
- Before publishing each topic to WordPress inside the batch, check if `completed_posts` already contains an entry for that exact topic name with a `wordPressPostId`. If yes, skip publishing.
- This protects against any future regressions where index tracking misfires.

### 4. Logging
- Log the resolved `lastCompletedIndex` at save time so we can confirm fix in next run.
- Log "Skipping WordPress publish — already published in prior attempt" when the safety net triggers.

### 5. Validation
- User starts a fresh bulk job → confirm logs show `current_index` advancing correctly between self-continues, no duplicate WP post IDs for the same topic.

### Out of scope
- No changes to `generate-post` (social profiles work continues separately).
- No DB schema changes.
- No UI changes.

