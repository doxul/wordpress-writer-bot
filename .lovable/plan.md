

## Restart Cancelled Jobs & Republish Failed Posts

### Problem
1. Cancelled jobs can't be restarted from the History tab
2. Posts with publish errors (generated successfully but failed WordPress upload) can't be retried without regenerating

### Changes

#### 1. `src/components/history/BulkJobHistory.tsx` — Add action buttons
- Add an **Actions** column to the table
- For `cancelled` jobs: show a "Restart" button that sets job status back to `pending` and invokes `bulk-generate` edge function
- For jobs with `publishErrors > 0`: show a "Retry Publish" button that collects the post IDs from `completed_posts` entries where `published === false && error exists && !skipped`, and invokes a new `republish-posts` edge function
- Add loading states for both buttons
- Refresh job list after action completes

#### 2. `supabase/functions/republish-posts/index.ts` — New edge function
- Accepts `{ postIds: string[], siteId: string, jobId: string }`
- Uses service role key to fetch posts and WordPress site credentials
- For each post ID: attempts to publish to WordPress (same logic as existing publish-post but without tags for speed, matching bulk-generate's publish approach)
- Updates post status to `published` on success, keeps `error` on failure
- Updates the job's `completed_posts` JSONB to reflect the new publish status for each post
- Handles HTML response detection (same WAF check as bulk-generate)

#### 3. `supabase/config.toml` — Register new function
- Add `[functions.republish-posts]` with `verify_jwt = false`

### Flow
- **Restart**: User clicks Restart → job status set to `pending` → `bulk-generate` invoked → job resumes from `current_index`
- **Retry Publish**: User clicks Retry Publish → `republish-posts` invoked with post IDs from error entries → each post re-attempted to WordPress → job's `completed_posts` updated with results

