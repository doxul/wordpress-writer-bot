# Listicle 2027: price spread, no numbering, GiftRabbit filter bar

Applies only to "listicle template 2027". Other templates, including "Listicle Template with 3 Best Products", stay untouched. Changes affect posts generated from now on; the two qtpiegifts posts can be regenerated afterwards.

## 1. Products across all price ranges (30 per post)
- Raise the target from 20 to 30 products per post.
- Search Amazon in three price bands for the same title/keyword:
  - Budget: under $50 (Cheap / Inexpensive) — about 10 items
  - Mid: $50–$100 (Moderate) — about 10 items
  - Premium: over $100 (Expensive / Luxury) — about 10 items
- Each band uses Amazon's own min/max price search filters, so premium items are actually found instead of only the cheapest results.
- The usual relevance, gender and age checks still apply to every band. If a band finds fewer than 10 related items, the other bands fill the gap; unrelated items are never added.
- Final order: the top 3 (Most Gifted, Best Bang For Your Buck, Fun For Anyone) stay first, then products are mixed so all price levels appear through the list.

## 2. Remove numbering
- Drop "#1", "#2" … from product titles. Banners on the top 3 stay.

## 3. Filter bar as an exact replica of GiftRabbit
- First step: capture the GiftRabbit filter bar (screenshot + its styles) and copy its spacing, borders, font sizes, label style, dropdown shape and search box exactly.
- All text dark; only the dropdown arrows use the brand color (custom arrow icon replacing the browser's default).
- Same filter behaviour as now (Price, Tags, Sort by, Search).

## Cost and time
- 30 products and three Amazon searches per post means more Amazon lookups and AI writing per post (about 1.5x the 20-product version), and longer generation time per post.

## Technical details
- `supabase/functions/generate-post/listicle-2027.ts`: `l27ItemCount` → 30; new tested helper `priceBands()` returning `{minPrice,maxPrice,target}` (PA-API `MinPrice`/`MaxPrice` in cents); new tested `mixByPriceTier()` ordering; remove `l27-num` span; restyle `.l27-filters`/`.l27-sel` to GiftRabbit values with `appearance:none` and inline SVG arrow in `pal.accent`.
- `generate-post/index.ts`: in the listicle_2027 branch only, run the band searches in parallel (50s limit), dedupe by ASIN, then existing filters.
- Update `listicle-2027` tests; deploy `generate-post`; render a sample card + filter bar to compare against GiftRabbit.
