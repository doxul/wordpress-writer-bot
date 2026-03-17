

## Plan: Replace Featured Image Template

Replace the current `banner-template.png` in Supabase Storage with the newly uploaded image.

### Steps

1. **Copy the uploaded image** to `public/banner-template.png` (overwrite existing)
2. **Upload to Supabase Storage** — update the file in the `featured-templates` bucket by deleting the old one and inserting the new one via a migration or manual upload
3. **Redeploy `generate-post`** edge function (no code changes needed — it already references the same filename)

### Files Modified

| File | Change |
|------|--------|
| `public/banner-template.png` | Replaced with new uploaded image |

No edge function code changes required — the `generateFeaturedImage` function already fetches `banner-template.png` from the storage bucket by name.

