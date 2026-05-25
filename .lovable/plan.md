# Hot-link featured images via Lovable Cloud + WP media cleaner

Stop filling Shebas/Tasty Chicken's WP disk by moving featured images to Lovable Cloud storage and hot-linking them. Backfill all existing posts on those two sites.

## Part 1 — Going forward: hot-link instead of WP upload

### Storage
- Create a new public storage bucket `post-images` (public read, only edge functions write via service role).
- Path convention: `post-images/{site_id}/{post_slug}-{timestamp}.{ext}`.

### Image flow change in `bulk-generate` (and `publish-post`)
Replace the current "fetch image → upload to `/wp-json/wp/v2/media` → set `featured_media`" block with:

1. Get the image source (recipe = Google/Bing scrape URL; others = AI base64/temp URL).
2. Fetch bytes → upload to `post-images` bucket → get public Lovable Cloud URL.
3. Set featured image on WP using a **FIFU-first, inline-fallback** helper:
   - **Try FIFU**: `POST /wp-json/wp/v2/posts/{id}` with `meta: { fifu_image_url: <cloud-url>, fifu_image_alt: <title> }`. If WP returns 200 and the meta sticks (verify via GET), done.
   - **Else inline fallback**: prepend `<img src="<cloud-url>" alt="<title>" class="hotlinked-featured" />` to `content`, leave `featured_media` unset.
4. Store the Lovable Cloud URL in `posts.featured_image_url` (already exists).
5. **Never call `/wp-json/wp/v2/media`** for new posts.

### Recipe template specifics
Recipe currently embeds the image inside the recipe card AND uploads to WP. After change: embed the Lovable Cloud URL inside the recipe card (already external → just swap source) and use the same URL for FIFU/inline. No template layout changes (templates are locked).

## Part 2 — Backfill cleaner for Shebas Recipe + Tasty Chicken Recipes

New edge function `cleanup-wp-media` invoked from a new admin UI button (per site).

### Per post loop (paginated, 20 posts at a time to stay under 50s)
For each WP post on the target site:

1. `GET /wp-json/wp/v2/posts/{id}?_embed` → read `featured_media` ID + media URL.
2. Skip if no featured media, or if URL is already on Lovable Cloud (`*.supabase.co/storage/...`).
3. Download the image bytes from WP.
4. Upload to `post-images/{site_id}/wp-{post_id}.{ext}` → get cloud URL.
5. Update WP post: set FIFU meta (with inline fallback if FIFU not active on that site) + unset `featured_media`.
6. `DELETE /wp-json/wp/v2/media/{media_id}?force=true` → frees disk on WP.
7. Update local `posts` row (if it exists) with new `featured_image_url`.
8. Log result to a new `cleanup_jobs` table (status, processed_count, failed_posts).

### Resilience
- Function processes a batch, returns progress, UI polls + re-invokes until done (same pattern as bulk-generate).
- Failures per post are logged but don't stop the batch.
- Idempotent: re-running skips already-migrated posts.

## Part 3 — UI

- Add "Cleanup WP Media → Lovable Cloud" button on each WordPress site card (Sites page).
- Shows confirmation modal: "This will move all featured images from <site> to Lovable Cloud and delete the originals from WordPress. Continue?"
- Progress bar driven by `cleanup_jobs` table polling, same look as bulk generation progress.

## Part 4 — User action required

User must install the **Featured Image from URL (FIFU)** plugin on Shebas Recipe and Tasty Chicken Recipes (free, from WP plugin directory) for the native featured-image slot to keep working in themes / RSS / OG tags. If not installed, inline fallback is used automatically — site still works, just no "featured image" thumbnail in archives.

## Technical details

- **Bucket**: `post-images`, public, RLS: anyone can SELECT, only service role can INSERT/UPDATE/DELETE.
- **New table** `cleanup_jobs`: `id, site_id, user_id, status, total_count, processed_count, freed_bytes, failed_posts jsonb, created_at, updated_at`.
- **Edge function** `cleanup-wp-media`: accepts `{ site_id, batch_size?: 20, cursor?: page_number }`; returns `{ done, next_cursor, processed, freed_bytes }`.
- **Shared helper** `setFeaturedImageHotlink(wpClient, postId, cloudUrl, title)` used by `bulk-generate`, `publish-post`, and `cleanup-wp-media` — FIFU first, inline fallback.
- **Templates are NOT modified** — image src is just swapped from WP URL to Lovable Cloud URL inside existing markup.
- **No prompt changes.**

## Out of scope

- Other sites (only Shebas Recipe + Tasty Chicken Recipes get backfilled now; new hot-link logic applies to all sites going forward).
- Migrating inline content images (only the featured image is moved; inline images in post body stay where they are).
