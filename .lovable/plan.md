

## Fix Custom Top Image: Missing Title Overlay & Upload Failures

### Two Issues Found

**Issue 1 — "best-hosting-for-web-applications" has image but no title on it**
When `customTopImageUrl` is provided (line 1192), the code skips `generateFeaturedImage(topic)` entirely and uses the raw custom image URL as-is. The `generateFeaturedImage` function is the one that overlays the title text on the banner. So the custom image gets uploaded without any title text.

**Issue 2 — "best-hosting-and-email-provider" has no image at all**
The edge function logs show: `Error uploading featured image: TypeError: connection reset`. The WP media upload failed on the first post due to a network error, and there's no retry logic for media uploads.

### Fix — `supabase/functions/generate-post/index.ts`

**1. Create a new function `overlayTitleOnImage(imageUrl, topic)` that:**
- Fetches the image from the provided URL (custom or template)
- Loads it with imagescript
- Renders the title text overlay (same logic as `generateFeaturedImage`: white Outfit Regular 55px, Title Case, centered)
- Returns a data URL with the composited image

**2. Update `generateFeaturedImage` to use this new helper** with the default template banner URL

**3. Update line 1192 — when `customTopImageUrl` is provided:**
- Instead of `Promise.resolve(customTopImageUrl)`, call `overlayTitleOnImage(customTopImageUrl, topic)`
- This overlays the title on the custom image just like it does on the default banner

### Fix — `supabase/functions/bulk-generate/index.ts`

**4. Add retry logic for WP media upload (lines 672-698)**
- Wrap the media upload in a retry loop (up to 2 retries with 2s delay)
- This handles transient connection resets

### Expected Result
- Custom images will have the post title overlaid, matching the default banner behavior
- Failed media uploads get retried, reducing missing-image posts

### Files Modified
- `supabase/functions/generate-post/index.ts`
- `supabase/functions/bulk-generate/index.ts`

