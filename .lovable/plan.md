

## Plan: Restrict Banner Featured Image to Infolist Template Only

### Problem
The `generateFeaturedImage` function (which creates the ManceWP.com branded banner) is called for **all** template types and returned as `featuredImageUrl`, which the publish function uploads as WordPress native featured media. This causes the networthroom.com article posts to show the ManceWP.com banner as their featured image.

### Changes

**File: `supabase/functions/generate-post/index.ts`**

1. **Recipe template** (~line 832): Replace `generateFeaturedImage(topic)` with `searchFeaturedImage(topic)` so the recipe card `<img>` tag gets an actual food photo from Google/Bing. Set `featuredImageUrl: null` in the response (~line 1033) so no WP featured media is set.

2. **Article/net worth template** (~line 1357): Replace `generateFeaturedImage(topic)` with `searchFeaturedImage(topic)`. Insert the found image as an `<img>` tag at the top of the article content (before the net worth box). Set `featuredImageUrl: null` in the response (~line 1455).

3. **Listicle template** (~line 1548): Replace `generateFeaturedImage(topic)` with `searchFeaturedImage(topic)`. Insert the found image as an `<img>` tag at the top of the listicle content. Set `featuredImageUrl: null` in the response (~line 1593).

4. **Infolist template** (~line 1097): Keep `generateFeaturedImage(topic)` as-is — this is the only template that should use the banner as WP featured media.

### Summary

| Template | Image source | Where it appears |
|----------|-------------|-----------------|
| Infolist | `generateFeaturedImage` (banner) | WP featured media |
| Recipe | `searchFeaturedImage` (Google/Bing) | `<img>` in recipe card |
| Article (net worth) | `searchFeaturedImage` (Google/Bing) | `<img>` in post content |
| Listicle | `searchFeaturedImage` (Google/Bing) | `<img>` in post content |

Redeploy `generate-post` edge function after changes.

