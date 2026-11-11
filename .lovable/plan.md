# Move the top 3 products to the end of the "10 More" list

## Goal
Today the 10-product list starts with the same 3 products shown in the Top 3 section, so readers see them twice in a row. The 3 top picks will become products #8, #9 and #10 of the list instead, so the list opens with 7 new products.

Example (Amazon order A1–A10, top picks A1–A3):
```text
Before: 1.A1 2.A2 3.A3 4.A4 ... 10.A10
After:  1.A4 2.A5 ... 7.A10  8.A1 9.A2 10.A3
```
Numbers are renumbered 1–10. Product text, photos, pros/cons and Amazon buttons travel with each product unchanged.

## Parts
1. **Future rewrites**: new posts in the paused run (and all future 3-best listicles) are built in the new order. Other templates untouched.
2. **Already-rewritten posts** (the earlier 561 + the ~142 in this run): a no-AI, no-cost fix that reorders the existing product blocks inside each post and renumbers them. Only the post content changes; title, link, photo, author and date stay the same. Backup of the current content is kept first.
3. **Combine with the heading fix**: the paused heading fix and this reorder run together as one pass per post, so each post is updated only once.
4. **Order of work**: deploy, test on the 80-year-old woman post, show you the result, then resume the rewrite and the combined fix across all posts.

Posts with fewer than 10 products: the top picks still move to the end. Posts where the product blocks can't be reliably found are skipped and listed in the report, not changed.

## Technical details
- `listicle-top3.ts`: add tested `listOrderTopLast(count, top3Idx)` returning `[rest in Amazon order..., ...top3Idx in Amazon order]`; use it in `index.ts` when building `listBody` (renumber via `idx + 1`).
- `rewrite-in-place/`: add tested `reorderTopLast(html)` that locates the product blocks between the "More" h2 and the end, identifies the top-3 by matching product names/ASINs against the Top 3 section, moves them last and rewrites the number badges. Extend the `fix_headings` action to apply both fixes and record `reorder_fix` in `check_result`.
- Cloudflare page cache may show the old order for a few hours.
