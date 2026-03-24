

## Add Custom Top Image Upload for Info List Template

### Overview
Add a toggle + image upload field to the Info List (infolist) template editor so you can upload a custom image to use as the top image (below the title) instead of the auto-generated featured image banner.

### Changes

**1. Database migration — add `custom_top_image_url` column to `content_templates`**
- New nullable text column: `custom_top_image_url`
- Stores the public URL of the uploaded image from storage

**2. Storage bucket — create `template-images` bucket**
- Public bucket for uploaded template images
- RLS policy: authenticated users can upload/read

**3. Update TypeScript type — `ContentTemplate` in `src/types/index.ts`**
- Add `customTopImageUrl?: string` field

**4. Update Template Editor UI — `src/components/templates/TemplateEditor.tsx`**
- Show a new section only for `infolist` type: "Custom Top Image"
- Toggle switch to enable/disable custom image
- When enabled: file input to upload an image + preview of current image
- Upload goes to `template-images` storage bucket
- Store the public URL in `customTopImageUrl`
- Pass the field through `onSave`

**5. Update `handleSave` in template editor**
- Include `customTopImageUrl` in the saved template data (only for infolist)

**6. Update app store — `src/stores/appStore.ts`**
- Map `custom_top_image_url` ↔ `customTopImageUrl` in insert/update/read operations

**7. Update cloud sync — `src/hooks/useCloudSync.ts`**
- Map the new DB column when loading templates

**8. Update edge function — `supabase/functions/generate-post/index.ts`**
- Accept `customTopImageUrl` in the `GenerateRequest` interface
- For infolist: if `customTopImageUrl` is provided, skip `generateFeaturedImage()` and use the custom URL instead
- Pass the custom URL as `featuredImageUrl` in the response

**9. Update GenerateForm — `src/components/generate/GenerateForm.tsx`**
- Pass `customTopImageUrl` from the selected template to the edge function request

### Files Modified
- `content_templates` table (migration)
- Storage bucket (migration)
- `src/types/index.ts`
- `src/components/templates/TemplateEditor.tsx`
- `src/stores/appStore.ts`
- `src/hooks/useCloudSync.ts`
- `supabase/functions/generate-post/index.ts`
- `src/components/generate/GenerateForm.tsx`

