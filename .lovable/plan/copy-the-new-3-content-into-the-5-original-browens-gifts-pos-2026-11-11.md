# Copy the new "-3" content into the 5 original Browens Gifts posts

## What happens
For each pair below, the article text of the private "-3" post replaces the article text of the original published post.

- gift-ideas-for-38-year-old-woman  <-  gift-ideas-for-38-year-old-woman-3
- gift-ideas-for-65-year-old-woman  <-  gift-ideas-for-65-year-old-woman-3
- gift-ideas-for-25-year-old-woman-birthday  <-  gift-ideas-for-25-year-old-woman-birthday-3
- gift-ideas-for-80-year-old-woman  <-  gift-ideas-for-80-year-old-woman-3
- gift-ideas-for-19-year-old-boy  <-  gift-ideas-for-19-year-old-boy-3

## What stays the same
Only the article text changes. On the original posts, the title, web address, featured image, categories, publish date, author, SEO settings and published status all stay the same.

## Safety
- Before anything changes, the current text of each original post is saved as a backup, so it can be restored if needed.
- The links to other Browens Gifts posts that the originals already had are added back into the new text. This is the same way earlier rewrites kept those links.
- After each update, I check that the original's title, web address and featured image are unchanged, and that its text now matches the "-3" version.

## The "-3" posts
They stay private and are left in place. They can be deleted later if you want.

## Technical details
- This is a one-off script using the site's WordPress login. For each original: read it in edit view, back up its raw content to /tmp and to a new `rewrite_items` job row, carry same-site links using the same approach as `internal-links.ts`, then POST `{content}` only. After that, re-read the post and compare title, slug and featured_media.
- No changes to app code or edge functions.
