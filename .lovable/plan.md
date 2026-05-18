## Goal
The active-job "Skipped" and "Failed" lists currently render every entry at once (one `<p>` per topic). Long lists slow the frontend. Show the latest 5 immediately and paginate the rest in groups of 5.

## Scope
Frontend only — `src/components/bulk/BulkGenerator.tsx`, the real-time issues block (lines ~524–572). No backend or job-data changes.

## Changes

1. Extract the per-job issues block into a small inner component `JobIssuesList` (kept inside the same file) that accepts `skippedPosts` and `failedPosts` arrays. Per-job local pagination state is needed and inline IIFE can't hold hooks, so a component is required.

2. Inside `JobIssuesList`:
   - `const PAGE_SIZE = 5;`
   - Show newest first: `[...posts].reverse()` for each list.
   - `useState(0)` for `skippedPage` and `failedPage`.
   - `visibleSkipped = reversedSkipped.slice(skippedPage*5, skippedPage*5+5)` (same for failed).
   - Render the visible slice (max 5 rows) inside the existing bordered container; drop the `max-h-40 overflow-y-auto` since the list is now bounded.

3. Add a compact pagination footer under each list, only when `posts.length > 5`:
   - "Showing X–Y of N (newest first)"
   - Prev / Next buttons with `ChevronLeft` / `ChevronRight` (already imported in this file after the previous change)
   - "Page A of B"
   - Match the styling already used in the topics pagination bar for visual consistency.

4. Replace the existing inline IIFE block (lines 525–572) with a single `<JobIssuesList skippedPosts={...} failedPosts={...} />` call, keeping the same "hide entirely when no issues" behavior.

5. Keep the colors, icons, and labels exactly as today (amber "⏭ Skipped (N)", destructive "✕ Failed (N)").

## Out of scope
- The completed bulk-job history view in `BulkJobHistory.tsx` (user asked about the running job's list).
- Backend, job data shape, generation pipeline.

## Expected outcome
Even with hundreds of skipped/failed entries on a running job, only 5 DOM rows per list are mounted at a time, so the Bulk Generate page stays responsive. Users can page through the rest with prev/next.
