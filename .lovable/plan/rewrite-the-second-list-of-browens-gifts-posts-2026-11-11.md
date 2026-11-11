# Rewrite the second list of Browens Gifts posts

## What's in the file
- 1,426 rows: 1,413 posts, plus 13 entries that aren't posts (4 pages, 4 categories, 4 broken links, 1 author page). The 13 non-posts get skipped.
- 217 of the posts were already rewritten in the last run, so they're removed.
- **1,196 posts are left to rewrite.**

## What I'll do
- Rewrite them in place with DeepSeek, the same way as the 561. Only the post content changes. The title, link, featured image, author, date and status all stay the same.
- Back up each post's old content first, keep its existing internal links, and check every post afterward.
- Run it as 3 jobs side by side. Progress shows in the In-place rewrites card on the Bulk tab.
- Any link that doesn't match a published post gets checked for a redirect. I'll rewrite the post it points to, unless that post was already rewritten.
- Report back the totals, any failures, and the cost.

## Estimates
- Cost: about $1.50–$2 (based on the last run's rate).
- Time: about 6 hours.
- Your site's page cache may keep showing old versions for up to a few hours after each post is updated.

## Technical details
- Stage the 1,196 slugs into 3 deepseek-only rewrite jobs (same site and template), each sized to its share of the list, then start them.
- After they finish, resolve the missing slugs by following their redirects, remove targets already rewritten, and stage the rest as one small follow-up job.
- No code changes.
