

## Fix: Add WordPress publish retry logic

**Problem**: When WordPress publishing fails due to transient network errors (connection reset), the post content is lost because there's no retry. The retry logic only covers the AI generation call, not the WordPress publish call.

**Solution**: Add a retry mechanism around the WordPress `fetch` call in `saveAndPublishPost` within `bulk-generate/index.ts`.

### Changes

**File: `supabase/functions/bulk-generate/index.ts`**

In the `saveAndPublishPost` function, wrap the WordPress API fetch call (lines 485-495) in a retry loop with 2 retries and a 3-second delay between attempts. This mirrors the existing retry pattern used for AI generation.

```text
Current flow:
  Generate AI content (with retries) → Save to DB → Publish to WordPress (NO retries)

Proposed flow:
  Generate AI content (with retries) → Save to DB → Publish to WordPress (with 2 retries, 3s delay)
```

Additionally, re-publish the failed post "doug evans cincinnati net worth" which has content saved but was never published.

### Scope
- Single file edit: `supabase/functions/bulk-generate/index.ts`
- Add retry loop (max 2 retries, 3-second backoff) around the WordPress fetch call at ~line 485
- No changes to content generation logic or quality

