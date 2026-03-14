

## Auto-Pause on Consecutive Post Failures

### Problem
When WordPress API breaks mid-job (credits expired, WAF block, etc.), the job keeps burning through topics, generating content that can't be published — wasting AI credits and time.

### Solution
Track consecutive publish failures during the generation loop. If 5+ posts fail in a row, auto-pause the job with a descriptive error message.

### Changes

**`supabase/functions/bulk-generate/index.ts`**

1. Add a `consecutivePublishErrors` counter (initialized to 0) before the main processing loop
2. After each `saveAndPublishPost` call, check the result:
   - If `completedPost.published === false && completedPost.error` → increment counter
   - If `completedPost.published === true || completedPost.scheduled === true` → reset counter to 0
   - If topic failed generation entirely (in `failedPosts`) → increment counter
3. After incrementing, check if `consecutivePublishErrors >= 5`:
   - Save progress (current_index, completed_posts, failed_posts)
   - Set job status to `paused` with error: `"Paused due to posts failing via the API. Please check API credentials, rate limits, or WAF settings."`
   - Return immediately (stop processing)

The check goes inside the inner generation loop (around line 1006-1028), right after each post is processed. This ensures the job stops as soon as the 5th consecutive failure is detected, mid-batch if needed.

