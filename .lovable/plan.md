

## Fix: FIFU featured images not showing until manual save

### Root cause
The FIFU plugin requires **two** meta fields to work without a manual save:
1. `fifu_image_url` — the external image URL (already set)
2. `_thumbnail_id` — must be set to `-1` to tell WordPress a featured image exists externally

Currently we only set `fifu_image_url`. Without `_thumbnail_id = -1`, WordPress doesn't recognize the featured image until the post is opened and saved in the editor.

### Changes

**File: `supabase/functions/bulk-generate/index.ts`**
- Update the FIFU meta update call to include `_thumbnail_id: "-1"` alongside `fifu_image_url`

**File: `supabase/functions/publish-post/index.ts`**
- Same change: add `_thumbnail_id: "-1"` to the meta object

Both files change a single line each — the `JSON.stringify` body to:
```json
{ "meta": { "fifu_image_url": "...", "_thumbnail_id": "-1" } }
```

No database or frontend changes needed.

