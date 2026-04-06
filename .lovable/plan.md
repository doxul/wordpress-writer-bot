

## Fix Missing Featured Image for Recipe Template

### Root Cause
In `supabase/functions/generate-post/index.ts`, the recipe template path:
- Searches for a featured image on line 932 (`searchFeaturedImage(topic)`) and stores it in `recipeImageUrl`
- But on line 1133, it **always returns `featuredImageUrl: null`** — the `recipeImageUrl` variable is never passed through to the response

This means every recipe post gets published without a featured image, even though one was fetched.

### Fix

**File: `supabase/functions/generate-post/index.ts`**

1. Change line 1133 from `featuredImageUrl: null` to `featuredImageUrl: recipeImageUrl || null`
2. This passes the already-fetched image URL through to the bulk-generate function, which then uploads it as WordPress featured media

That is the only change needed. The bulk-generate function already has the media upload and retry logic in place (lines 672-710).

### Files Modified
- `supabase/functions/generate-post/index.ts` (1 line change)

