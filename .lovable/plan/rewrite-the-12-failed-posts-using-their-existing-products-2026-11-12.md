# Rewrite the 12 failed posts using their existing products

## Goal
For the 12 posts where the Amazon search found too few products, keep the products already on each page and rewrite only the writing around them in the new 3-best-products layout (top 3 cards, "10 More" heading, top 3 moved to the end of the list). No new Amazon search.

## What happens
1. Read each post's current content and pull out its products: Amazon link (product ID), name, and image. (Checked: "marriage-gifts-for-men" has 10 Amazon products on the page.)
2. Look up those exact product IDs on Amazon for their details (features, brand) so names and descriptions stay accurate. If a lookup fails, use the name and image from the page.
3. Rewrite with DeepSeek like the earlier posts: intro, product names, descriptions, pros/cons, in the same order as the products on the page. Top 3 = the first 3 products.
4. Same safety steps as before: old content backed up first, internal links kept, only the content changes; title, link, featured image, author and date checked afterwards.
5. If a post has fewer than 4 usable products on the page, it is skipped and left unchanged, and I list it.

## Technical details
- New `existing-products.ts` helper in rewrite-in-place (tested) that extracts ASIN, name, image in page order and de-duplicates.
- rewrite-in-place passes these as a product list to generate-post; generate-post's listicle_top3 uses the provided list instead of `top3AmazonQuery` search (GetItems by ASIN for fact sheets). Normal runs unchanged.
- Run as one 12-item deepseek-only job; report results and cost.
