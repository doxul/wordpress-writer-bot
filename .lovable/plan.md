# Show only the top 300 posts in Shebas Recipes listings (temporarily)

## Goal
Every post stays published, and every post URL keeps working for visitors and search engines. Only the places that list posts will show your top 300 posts (from the Independent Analytics file you uploaded):
- Sitemap (Rank Math post sitemap)
- The /posts/ blog page and its page numbers. With 300 posts the page count drops from about 115 to about 12.
- Site search (?s=chicken)
- Category, tag, author and date archive pages, plus the home page's latest-posts list, so the hidden posts don't show up there instead

You can turn it off at any time with one switch, and everything goes back to how it was.

## How it works
1. I build a small WordPress snippet that holds the IDs of your top 300 posts. Ties at 5 views are broken by visitor count, the same way as the earlier list.
2. You paste it into WPCode on shebasrecipes.com: Add Snippet, then PHP, then Activate. This is the same way you added the analytics reader earlier.
3. The snippet:
   - limits blog, search and archive lists to those 300 IDs. Pages and post pages opened directly are not touched.
   - drops every other post from the Rank Math sitemap and fixes the sitemap post count.
   - never runs in WP Admin or on the REST API, so the dashboard, the bulk generator and the slug sync still see every post.
   - has an on/off switch at the top (`SHEBAS_TOP300_ON`), or you can simply deactivate the snippet in WPCode.
4. I also give you a CSV of the 300 kept posts so you can check the list.

## After you activate it
I'll check from outside the site that:
- /posts/ shows about 12 pages
- searching "chicken" only returns top-300 posts
- the post sitemap lists 300 URLs
- a hidden post, such as one outside the top 300, still opens normally (HTTP 200)

## Things to know
- I'll filter the lists the same way for everyone, people and search engines. Showing Google different lists than people see counts as cloaking and can be penalized. Hidden posts stay indexed through their URLs and the links already pointing to them.
- Taking posts out of the sitemap can slowly lower how often Google re-crawls them. It doesn't remove them from Google. Turning the snippet off puts them back in the sitemap.
- Your theme's "related posts" boxes and widgets usually use their own lists. I'll include them only if they follow the same site-wide filter. I'll report any that still show hidden posts.
- Nothing changes in WordPress post status, slugs or URLs. Nothing is changed in this app.

## Technical details
- Hook `pre_get_posts`: if `!is_admin() && $q->is_main_query() && (is_home() || is_search() || is_archive())` and post_type is post (or unset), set `post__in` to the ID array. For search, also set `post_type` to post so pages still… no, keep pages: apply `post__in` only to the post type by switching to a `posts_where` clause `(post_type <> 'post' OR ID IN (...))`.
- Rank Math: `rank_math/sitemap/entry` returns false for post entries whose ID is not in the list. `rank_math/sitemap/posts_to_exclude` (or `exclude_post`) hides the rest from the index count.
- Also hook the WP core sitemap with `wp_sitemaps_posts_query_args` as a fallback, plus the feed (`is_feed`).
- Flush the LiteSpeed cache after activation; the instructions will say so.
- Deliverables go in Files: `shebas-top300-listing-filter.php.txt` and `shebas-top300-kept-posts.csv`.
