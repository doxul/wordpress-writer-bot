

## Issue: Paused Bulk Job Shows No Useful Post Data

### Root Cause

The paused job `486cd5b0` processed 63 topics but **every single WordPress publish failed** because the WordPress site (`bestcompu.com`) is returning HTML (`<!DOCTYPE...`) instead of JSON for API responses — even with HTTP 200 status. This means:

1. **All 63 posts exist in the database** but with `status: 'error'`
2. **The History tab metrics are misleading**: it shows 63 as "Published" (because they're in `completed_posts` without `skipped: true`), but none actually published
3. **The WordPress API is broken** — it's returning an HTML page (likely a WAF, security plugin, or caching layer intercepting REST API requests) instead of JSON

### Two Problems to Fix

#### 1. Fix History tab metrics to distinguish "published" vs "publish failed"
Currently the metric logic counts anything not skipped as "published." Posts with `published: false` and an `error` field should count separately.

**In `src/components/history/BulkJobHistory.tsx`**, update `parseJobMetrics`:
```
published = completed where published === true (or scheduled === true)
publishFailed = completed where published === false and error exists
skipped = completed where skipped === true
failed = failed_posts array length
```

Add a new "Errors" column to the table showing the `publishFailed` count in orange/red.

#### 2. Fix WordPress response parsing to handle HTML responses
The code at line 536 does `JSON.parse(wpResponseText)` on a 200 response, but WordPress is returning HTML. 

**In `supabase/functions/bulk-generate/index.ts`**, before `JSON.parse`, check if the response starts with `<` or doesn't look like JSON. If so, treat it as a failed publish attempt (retry or mark as error with a clearer message like "WordPress returned HTML instead of JSON — check security plugins or WAF settings").

### Summary of Changes
1. **`src/components/history/BulkJobHistory.tsx`** — Fix metrics: add "Publish Errors" column, properly count published vs publish-failed posts
2. **`supabase/functions/bulk-generate/index.ts`** — Add HTML response detection before JSON.parse; retry if HTML received (the actual post may have been created); log a clear error message

