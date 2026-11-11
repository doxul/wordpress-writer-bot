# "10 More" heading below the top 3 products

## What changes
The heading that sits below the 3 featured products currently repeats the post title (e.g. "Top 10 Best Gift Ideas For 80-Year-Old Woman in 2026"). It will become "10 More ..." with leading "Top 10", "Top", "Best", "The", "Our" etc. removed, keeping the rest of the title and year:
- "Top 10 Best Gift Ideas For 80-Year-Old Woman in 2026" -> "10 More Gift Ideas For 80-Year-Old Woman in 2026"
- "Best Gifts For Dad 2026" -> "10 More Gifts For Dad 2026"

The number follows how many products are actually in the lower list (normally 10). Only this one heading changes; the post title, link, image, author and everything else stay the same. This is a small edit to the 3-best-products listicle layout only; other templates are not touched.

## Steps
1. Add the heading rule (with tests) to the 3-best-products layout so every post rewritten from now on gets it.
2. Resume the paused rewrite of the second list (1,110 remaining) with the new heading.
3. Fix the 83 posts already rewritten in this run: replace only that heading text in the live content (no AI rewrite, no cost), back up first, verify title/link/image unchanged.
4. Then do the same heading-only fix for the earlier 561 posts.
5. Report counts fixed, any posts where the heading could not be found, and remind that the site's page cache may show old versions for a few hours.

## Technical details
- New tested helper `moreHeading(title, count)` in `generate-post/listicle-top3.ts`, used where the lower-list heading is built.
- Heading-only fix: a small batch action in `rewrite-in-place` that reads each completed `rewrite_items` post from WordPress, swaps the heading text, and sends only `content` back, storing the prior content as backup.
