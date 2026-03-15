

## Why the Numbers Don't Add Up (391 + 99 + 5 = 495, not 490)

### Root Cause

The `completed_posts` array has **490 entries** and `failed_posts` has **5 entries**, totaling 495 for 490 topics. Database query confirms **3 of the 5 failed topics also exist in `completed_posts`** as non-skipped (successfully generated) entries.

This happens because across multiple restart cycles, a topic can:
1. **Fail** in one run → gets added to `failed_posts`
2. **Succeed on retry** in a later run → gets added to `completed_posts`
3. But the old `failed_posts` entry is **never removed**

The `completed_posts` array has a deduplication guard for skipped posts (line 944: `alreadyRecorded` check), but there's **no equivalent guard for `failed_posts`** — when a previously-failed topic succeeds on retry, its `failed_posts` entry persists.

### Fix

1. **In `bulk-generate/index.ts`** — After a topic is successfully generated and added to `completed_posts`, remove any matching entry from `failed_posts`:
   ```
   // After completedPosts.push(saveResult.completedPost):
   const failIdx = failedPosts.findIndex(fp => fp.topic === topic.name);
   if (failIdx !== -1) failedPosts.splice(failIdx, 1);
   ```

2. **In the UI counting** — As a safety net, subtract overlapping topics so the displayed total never exceeds `total_count`. Filter `failed_posts` to exclude any topic already in `completed_posts`:
   ```
   const failedPosts = (job.failed_posts || []).filter(
     fp => !completedPosts.some(cp => cp.topic === fp.topic)
   );
   ```

Both fixes are small — a 2-line addition in the edge function and a filter adjustment in BulkGenerator.tsx.

