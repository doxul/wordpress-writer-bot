# Rewrite top 570 Browens Gifts posts with the 3-best-products template

## What the file contains
586 rows: 570 are posts. The other 16 (home page, categories, author page, 6 broken links) are skipped.

## Approach: update each post in place, don't create new ones
Each existing WordPress post keeps its ID, URL, title, featured image, publish date and comments. Only the post body is replaced with the new template. This means:
- No redirects needed and search rankings carry over.
- No duplicate posts.

## Steps
1. **Back up first.** Download every one of the 570 posts from WordPress: ID, title, URL, featured image, and the full current body. Save it as a backup file so any post can be restored if needed. Posts whose URL no longer matches a live post are listed and left alone.
2. **Small test (5 posts).** Rewrite 5 posts with Llama only through the bulk run, put the new body on the original posts, and send you the links to check.
3. **Full run (remaining 565).** Run in groups of 100 that pause between each so you can stop it. Same Llama-only setup, using the Browens Gifts colour/font you pick on the Bulk page.
4. **Check afterwards.** Compare every post with the backup: URL, title and featured image must match exactly, the new body must contain the 3 top picks and 10 products, and there must be no stray product-name lines. Anything that doesn't match gets fixed automatically and listed in a final report (CSV).

## Details
- The topic for each rewrite is the post's current title, so the products match the existing title.
- The new body will not add its own photo at the top. The existing featured image stays as the post's featured image.
- Posts stay published the whole time. Each one changes only when its new body is ready.
- Cost: about $0.0005 per post, roughly $0.30 for all 570. Time: around 1–2 minutes per post.

## Technical notes
- Add an "update existing post" mode to the bulk run for listicle_top3: each topic has a `target_post_id`. generate-post sends a PUT to `/posts/{id}` with only `content` (no title, slug, or featured_media), so those fields can't be changed.
- Backup goes in a table plus a CSV in Files. The check step reads WP fields again and compares them with the backup.
- The template, layout and prompts stay as they are.
