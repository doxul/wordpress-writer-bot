# Fresh WordPress post index for topics

## What's wrong now
The "Sync slugs from WordPress" button only adds or updates URLs; it never removes ones that are gone. QTPie's saved URL list still holds 1,304 old posts (1,298 private, 6 published) even though you trashed them, so new keywords get skipped as "already published".

## What changes
1. **Sync becomes a full refresh.** When a sync finishes all pages successfully, any saved URL for that site that WordPress no longer returned (trashed or deleted posts) is removed. If the sync fails partway, nothing is removed, so a WordPress hiccup can never wipe the list.
2. **Trashed posts never count.** Only published, scheduled, draft, pending and private posts are saved; trashed ones are ignored.
3. **Adding topics runs a fresh sync first.** When you press Add in the Topics tab (and when you press Clean up topics), the app syncs that site's URLs from WordPress, shows "Checking WordPress for existing posts…", waits for it to finish, then runs the duplicate check against the fresh list. If the sync fails, you're told and can choose to continue with the old list or cancel.
4. **Bulk runs double-check old matches.** Before a bulk run skips a topic because the saved list says it exists, it confirms with WordPress; if the post is gone, the stale entry is removed and the topic is written.
5. **QTPie today:** after the change I run a sync for QTPie and confirm its saved list is empty (or only holds posts that still exist), then add a few test keywords to confirm none are skipped as duplicates.

## Technical details
- `sync-wp-slugs`: store the job's start time; on the final "all pages empty" completion, delete `wp_slug_cache` rows for the site with `synced_at` older than the start. Request `status=publish,future,draft,pending,private` explicitly. Keep the stale-row pruning in a tested local helper.
- `Topics.tsx`: before `loadSiteSlugs`, invoke `sync-wp-slugs` and poll `wp_slug_sync_jobs` until completed/failed (reuse an existing running job for the site).
- `bulk-generate` Phase A: for cache hits, verify via the existing WP slug lookup (batched, parallel); a 401/403 still pauses the job per `wp-access.ts`; on a confirmed miss, delete the cache row and treat as new.
- AGENTS.md rule: slug sync is a full refresh that prunes only after a complete successful pass.
