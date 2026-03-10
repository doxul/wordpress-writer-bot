

## Plan: Real-time WordPress duplicate checking in bulk generation

### Problem
The current skip logic (lines 658-678 in `bulk-generate/index.ts`) only checks the local database's `posts` table for matching titles. It does not check WordPress directly, so posts that were published outside the app, or from previous jobs that didn't get tracked locally, are not detected.

### Solution
Replace the local DB duplicate check with a real-time WordPress REST API search for each batch of topics. This will check for posts in any status (publish, draft, pending, future/scheduled, private) directly on the WordPress site.

### Changes

**File: `supabase/functions/bulk-generate/index.ts` (lines ~658-678)**

Replace the existing local DB duplicate check block with:

1. For each batch, query the WordPress REST API using `wp-json/wp/v2/posts?search=<topic>&status=publish,draft,pending,future,private` (same approach as the existing `check-wordpress-posts` edge function)
2. Use the site credentials already available in `siteInfo` (fetched at line ~209)
3. Compare search results against topic names (case-insensitive, includes partial matching)
4. Mark matched topics as skipped with `{ skipped: true, reason: 'Already exists on WordPress (status)' }`
5. Only generate posts for topics that have no matching WordPress post

The matching logic will check if the topic name appears in the post title or vice versa (case-insensitive), similar to the existing `check-wordpress-posts` function. The search will include `future` status to also catch scheduled posts.

No changes needed to the frontend (`BulkGenerator.tsx`) -- the skip tracking already handles `skipped` posts in the UI display (lines 418-429).

### What stays the same
- No changes to the `check-wordpress-posts` edge function (it's used elsewhere)
- No changes to the frontend UI
- No changes to any other files
- The batch processing, self-continue, and pause/cancel logic remain untouched

