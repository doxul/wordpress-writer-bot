## Goal

Stop using FIFU. Every published post gets exactly one inline `<img>` at the top of the content. Generate the image with up to 3 attempts. If all attempts fail, still publish the post without an image (do not leave it as a draft).

## Changes — `supabase/functions/publish-post/index.ts`

### 1. Ensure a featured image exists (with retries)

Before building the WordPress payload:

- If `post.featured_image_url` is empty/null:
  - Call the image-generation path (same Gemini image model used by `generate-post`) up to **3 times**.
  - On the first success, upload the bytes to the `post-images` Cloud bucket and save the URL back to `posts.featured_image_url`.
  - If all 3 attempts fail, log the error and continue with `cloudImageUrl = null`. Do NOT abort. Do NOT mark as draft.
- If `post.featured_image_url` already exists but is not in the `post-images` bucket, keep the existing re-upload logic.

### 2. Replace FIFU with a single inline `<img>` at the top

Remove the FIFU meta path entirely:

- Drop `wpPostData.meta = { fifu_image_url, fifu_image_alt }`.
- Drop the post-publish FIFU verification + fallback block.
- When `cloudImageUrl` is present, prepend exactly one inline `<img>` to the content before sending to WordPress:
  ```html
  <img src="{cloudImageUrl}" alt="{title}" class="hotlinked-featured"
       style="width:100%;height:auto;display:block;margin-bottom:1rem;" />
  ```
- Idempotency guard: if the content already starts with an `<img class="hotlinked-featured">`, do not add a second one (prevents the Tom Cruise duplicate case on re-publish).
- Always send `featured_media: 0` so WordPress never attaches its own featured image.
- When `cloudImageUrl` is null (all 3 retries failed), publish the post as-is with no image.

### 3. Status handling

- Publishing always proceeds. `posts.status` becomes `published` whether or not an image was attached.
- If image generation failed all 3 times, store a short note in `posts.error` like `"published without image after 3 attempts"` but keep `status = 'published'`.

## Out of scope

- No template/prompt changes.
- No new edge function, no backfill UI in this change (existing posts can be fixed later by re-publishing).
- No DB schema changes.

## Verification

1. Republish Tom Cruise → confirm exactly one `<img class="hotlinked-featured">` at the top, no FIFU meta, no duplicate.
2. Clear Mamoudou Athie's `featured_image_url` and republish → confirm a new image is generated, uploaded to Cloud, and inserted at the top.
3. Force image generation to fail (temporary bad model id) and republish → confirm post still publishes, no image, `status = 'published'`, `error` field notes the failure.

## Memory update

Update the "Hot-link Featured Images" core memory: featured images are now inline `<img class="hotlinked-featured">` only; FIFU is no longer used by the publish path.
