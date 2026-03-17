

## Plan: Update Featured Image Dimensions, Gradient & Set as WordPress Featured Image

### Two Changes

**1. Update Mistral image prompt** in `generate-post/index.ts` (~line 521):
- Change dimensions from `1200x628` to `1200x400`
- Change gradient from `#57257D to #8B1A6B` to match the uploaded sample: deep dark purple `#2D1B4E` on left → rich purple `#57257D` center → warm mauve-brown `#8B5E6B` on right

**2. Set featured image as WordPress `featured_media`** instead of just prepending an `<img>` tag

Currently, all three publishing locations (`publish-post`, `bulk-generate`, `republish-posts`) just prepend the image as an inline `<img>`. To set a proper WordPress featured image, we need to:

1. **Download the image** from the Mistral signed URL
2. **Upload it to WordPress Media Library** via `POST /wp-json/wp/v2/media` with the image binary
3. **Set `featured_media`** on the post to the returned media ID
4. **Remove the inline `<img>` prepend** since WordPress will display the featured image natively via the theme

This needs to be done in all three files that publish to WordPress:

| File | Change |
|------|--------|
| `supabase/functions/generate-post/index.ts` | Update Mistral prompt (dimensions + gradient) |
| `supabase/functions/publish-post/index.ts` | Add `uploadToWordPressMedia()` helper; upload image → set `featured_media` on WP post; remove inline `<img>` prepend |
| `supabase/functions/bulk-generate/index.ts` | Same: upload image to WP media, set `featured_media`, remove inline `<img>` |
| `supabase/functions/republish-posts/index.ts` | Same: upload image to WP media, set `featured_media`, remove inline `<img>` |

### Technical Details

**WordPress Media Upload flow** (shared helper added to each file):
```typescript
async function uploadImageToWordPress(imageUrl, wpUrl, credentials, title) {
  // 1. Fetch image from URL
  const imgResponse = await fetch(imageUrl);
  const imgBlob = await imgResponse.blob();
  
  // 2. Upload to WP media library
  const mediaResponse = await fetch(`${wpUrl}wp-json/wp/v2/media`, {
    method: 'POST',
    headers: {
      'Authorization': `Basic ${credentials}`,
      'Content-Disposition': `attachment; filename="${slug}.png"`,
      'Content-Type': 'image/png',
    },
    body: imgBlob,
  });
  
  const media = await mediaResponse.json();
  return media.id; // WordPress media ID
}
```

Then when creating the WP post:
```typescript
wpPostData.featured_media = mediaId;
// No more inline <img> prepend
```

