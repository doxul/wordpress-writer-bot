

## Root Cause: Duplicate entries in `completed_posts`

The paused job (`1dae3e59`) has **1,644 entries** in `completed_posts` despite only having **1,000 topics**. The data shows massive duplication — e.g., "zachirific net worth" appears **186 times**.

### Why this happens

When the function hits the time/batch limit **during generation** (line 1072), it saves `current_index = scanIndex` — the **start** of the current scan batch, not the end. This is intentional so the scan batch is retried on restart.

However, when the function restarts and re-processes those same topics, **line 1121** blindly pushes to `completedPosts` without checking if the topic already exists:

```javascript
completedPosts.push(saveResult.completedPost);  // No dedup guard!
```

The duplicate scan has an `alreadyRecorded` guard (line 1019) for skipped topics, but **generated posts have no such guard**. Every restart re-generates topics from `scanIndex`, creates duplicate WordPress posts, and appends duplicate entries.

### Fix: Two changes in `supabase/functions/bulk-generate/index.ts`

**1. Add dedup guard before pushing to completedPosts (line ~1120)**

Before `completedPosts.push(saveResult.completedPost)`, check if the topic already exists:

```javascript
const alreadyCompleted = completedPosts.some(
  (cp: any) => cp.topic === saveResult.topic.name && !cp.skipped
);
if (!alreadyCompleted) {
  completedPosts.push(saveResult.completedPost);
}
```

**2. Clean up existing duplicates in the paused job**

Run a one-time database update to deduplicate the `completed_posts` array for the affected job, keeping only the last entry per topic.

### Optional: Fix the metrics display

The `BulkJobHistory` component in the frontend should also be aware that `completed_posts` may have dupes. But fixing the root cause in the edge function is the priority — the UI will show correct numbers once the data is cleaned.

