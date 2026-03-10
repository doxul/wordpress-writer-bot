

## Plan: Scrape Google Images for featured images + set via FIFU plugin

### How it works

The "Featured Image from URL" (FIFU) WordPress plugin stores external image URLs as featured images using the post meta key `fifu_image_url`. When creating/publishing a WordPress post via the REST API, we can set this meta field to an external image URL, and FIFU will display it as the featured image — no need to upload the image to WordPress media library.

### Implementation

**1. Add a `searchGoogleImage()` function to `supabase/functions/generate-post/index.ts`**
- Same scraping approach as YouTube: fetch `https://www.google.com/search?q=<topic>&tbm=isch` with a browser-like User-Agent
- Extract the first image URL from the HTML response using regex (Google embeds image URLs in JSON data within the page)
- Return the image URL string (or empty string on failure)
- Called during post generation alongside YouTube search, running in parallel

**2. Return the image URL in the generate-post response**
- Add a `featuredImageUrl` field to the response JSON alongside `title`, `content`, `excerpt`

**3. Update `supabase/functions/bulk-generate/index.ts` to set FIFU meta on WordPress publish**
- After creating the WordPress post (line ~476), if a `featuredImageUrl` is present, make a second API call to update the post's meta: `POST wp-json/wp/v2/posts/{id}` with `{ meta: { fifu_image_url: imageUrl } }`
- This tells the FIFU plugin to use that URL as the featured image

**4. Update `supabase/functions/publish-post/index.ts` similarly**
- When publishing a single post, check if the post has a `featured_image_url` stored, and set the FIFU meta field

**5. Store the featured image URL in the `posts` table**
- Add a `featured_image_url` column to the `posts` table so the scraped URL persists with the post

### Files to change
- `supabase/functions/generate-post/index.ts` — add `searchGoogleImage()`, return URL in response
- `supabase/functions/bulk-generate/index.ts` — set FIFU meta after WordPress publish
- `supabase/functions/publish-post/index.ts` — set FIFU meta after WordPress publish  
- Database migration — add `featured_image_url` column to `posts` table

### Important notes
- Google image scraping can be fragile (similar to YouTube scraping). If it fails, posts will simply have no featured image — graceful degradation.
- The FIFU plugin must be installed and activated on the WordPress site for this to work. Without it, the meta field will be ignored.

