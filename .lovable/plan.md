# Listicle 2027: bigger banners, new pills, AI category tags, 20+ products

Only the "listicle template 2027" changes. The "3 Best Products" template and every other template stay as they are. Posts that already exist keep their old layout until they are generated again.

## 1. Layout changes

- **Top 3 banners:** bigger black ribbon in white 20px bold (700) text, wrapping around the card's top-left corner like the GiftLab example. A small folded triangle tucks behind the card edge so it looks like it wraps around.
- **Pills:** all pills get the background `#F6EDE9` with no grey border, like the example.
- **Rating pill:** reads "Our Rating" followed by the stars and number (for example "Our Rating ★★★★½ 4.6").
- **Price pill:** reads "Price" followed by the dollar signs. Filled `$` signs stay in the brand color.
- **Category pill:** the tag icon uses the brand color.
- **Buy on Amazon button:** 20px of space above and below it.

## 2. Price filter labels

The Price dropdown will show: All, Cheap, Inexpensive, Moderate, Expensive, Luxury. Each label maps to 1–5 dollar signs, using the current price brackets: under $25, $25–50, $50–100, $100–250, over $250.

## 3. Categories written by AI instead of Amazon

Amazon's category data is too thin, so we stop using it for tags. The writer model (Llama 3.1 8B, the same small Llama the template already uses) picks one category per product from a fixed list, based on the product name and its fact sheet:

Food & Drink, Gadgets, Tools & Hardware, Sports & Outdoors, Fashion, Jewelry, Beauty, Home & Kitchen, Garden, Books, Arts & Crafts, Games & Toys, Health & Wellness, Travel, Pets, Office, Decor, Experiences, Gifts.

- All products get their categories from one AI call, so this doesn't slow the post down much.
- If the AI returns something outside the list, or nothing, a keyword fallback picks the category from the product name, with "Gifts" as the last resort.
- The Tags filter lists only the categories that actually appear in the post.

## 4. 20+ products per post

- The 2027 template aims for 20 products. A post still publishes if it ends up with at least 15.
- **Wider but still relevant search:** we keep the exact-title search first, then add looser related searches (for example "gifts for elderly women", "gifts for women over 70", "gifts for grandma"). Each product must still pass the current relevance, audience-gender and age checks, so unrelated items are dropped.
- The top 3 banners still go to Amazon's first three results for the exact title.
- Descriptions and pros/cons are written in parallel batches to stay within the time limit for each post.

## Technical details

- `generate-post/listicle-2027.ts`: banner CSS (`.l27-banner` with a 20px/700 font and a `::after` fold), pill background `#F6EDE9`, "Our Rating" and "Price" labels, `pal.accent` on the tag SVG, `.l27-buy` wrapper `margin:20px 0`, price filter options from `PRICE_LABELS` plus "All". `tagFor` is replaced by `normalizeCategory(aiLabel, productName)` with a fixed allowlist and keyword fallback.
- New `buildCategoryPrompt` / `parseCategories`, tested, called once per post on the listicle model route (Llama 3.1 8B). This applies only when the template is `listicle_2027`.
- `index.ts`: for `listicle_2027`, the target item count is 20 (minimum 15), the candidate pool target goes up, and `top3BroaderQueries` variants are appended after the exact query. The existing relevance, gender and age filters stay. Description/extras chunking (`TOP3_DESC_CHUNK`) runs in parallel waves. `listicle_top3` behaviour is unchanged.
- Tests in `listicle-2027_test.ts`: price filter labels, category normalization and fallback, parsing of the category answer, and the 20-item target versus the 15 minimum. Deploy `generate-post`, then render a sample to check visually.

## Risks

- 20 products roughly doubles the AI and Amazon work per post. Bulk runs take longer, and a post can time out if Amazon is slow. If a post hits the time limit, it falls back to the products it already has, as long as there are at least 15.
- Very narrow titles may still find fewer than 20 related products. Those posts publish with fewer rather than adding unrelated items.
