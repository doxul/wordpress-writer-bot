# Creator Connections campaigns and product priority

## Goal
A new **Creator Connections** tab where you save the campaigns you accepted on Amazon, with each product's ASIN, commission rate and end date. When a bulk run writes a gift post, it checks this list first. The best-matching active products with the highest commission take slots 1–3 of the post, and normal Amazon search results fill the rest of the list.

## 1. Creator Connections tab
- A new tab next to Topics, Bulk Generate and the others.
- **Campaign list:** campaign name, brand, commission %, start and end date, status (Active / Expiring soon / Expired), product count, and which websites it applies to (all, or the ones you pick).
- **Add campaign:** a form for name, brand, commission %, start and end date, websites and notes.
- **Products inside a campaign:** ASIN, product name (optional), commission % (if blank, the campaign's rate is used), target keywords or audiences (for example "men, father, dad, uncle, husband, boyfriend, grandpa"), and an on/off switch.
- **Bulk upload:** paste rows or upload a CSV with the columns `asin, commission, end_date, campaign, keywords`. You see a preview with invalid ASINs, duplicates and past end dates flagged before saving.
- **Fetch details:** for each ASIN the app pulls the title, photo, price and category from Amazon once and saves them. You don't need to type product names.
- **Usage stats:** how many posts each product appeared in, and when it was last used.
- **Expired campaigns** turn grey on their own and are never used again. You can delete or archive them.

## 2. How products match a keyword
Matching runs for every gift post, and it is a two-step check.

1. **Audience match (free, rule-based).** The keyword's audience is read with the gender and age helpers that already exist. "gifts for men", "gifts for father" and "gifts for uncles" all become *adult male*. A product tagged "men" or "father" matches any adult-male keyword. A product for the opposite gender or the wrong age group is never used. These are the same safety rules normal products already follow.
2. **Topic fit.** If a product has its own keywords (such as "golf" or "watch"), it is only used for posts whose keyword shares those words or is a general audience keyword. For example, a luxury watch tagged "men, father" shows up for "gifts for men" and "gifts for dad". It does not show up for "gifts for golfers", unless you tagged it "golf".
3. **Ranking.** Matching active products are sorted by commission % (highest first). Ties go to the product used in fewer recent posts, so the same 3 items don't show up on every post. Up to 3 are taken.
4. **Placement.** Those products take positions 1, 2 and 3 and get the existing top-three badges. Amazon search results fill positions 4 and onward. If one of them also comes up in the normal search, it is not repeated.
5. If fewer than 3 match, the free top slots are filled by the normal Amazon order. If none match, the post is built exactly as it is today.

## 3. Bulk run behaviour
- This works in Listicle 2027 and the Top 3 listicle, for both live runs and DeepInfra batch runs. The Amazon research step adds the campaign products before writing starts, so the AI writes their descriptions, pros and cons in the same batch, at no extra cost.
- Before use, each product's price and stock are re-checked with one Amazon lookup per post (all up to 3 ASINs in one call). Unavailable items are skipped for that post.
- The 5-product minimum still counts campaign products.
- A switch in Bulk Generate, **Prioritize Creator Connections products** (on by default), lets you turn this off for any run.
- Posts that are already published are not changed.

## 4. Checks
- Small tests for the audience matching (men / father / uncles → male adult; women items never in men posts), for commission ranking, for dropping expired campaigns, and for the top-3 placement with no duplicates.
- One private test post for "gifts for men" with a sample watch ASIN, checked in WordPress.

## Technical details
- New tables `creator_campaigns` (name, brand, commission_pct, starts_at, ends_at, site_ids uuid[], notes, archived) and `creator_campaign_products` (campaign_id, asin unique per campaign, commission_pct nullable, audience_tags text[], keywords text[], active, title, image_url, price, category, last_fetched_at, use_count, last_used_at). Each table gets grants, row-level security and policies that match the app's existing anonymous-access setup.
- New tested helper `supabase/functions/generate-post/creator-picks.ts`: `matchCreatorProducts(keyword, products, now)` and `mergeCreatorTop3(creatorCards, amazonCards)`.
- It hooks in where the Listicle 2027 pool is built (around `l27FallbackQueries` in `generate-post/index.ts`) and around `pickTop3ByAmazonOrder`, so campaign cards come first. The prepare step in `bulk-generate` stores them in `prepared` so batch output keeps them.
- The ASIN detail fetch uses the existing Amazon GetItems path.
- A new `src/components/creator/CreatorConnections.tsx` tab with a CSV parser in `src/lib/creatorCsv.ts` (tested).
- A `prioritize_creator boolean default true` column on `bulk_generation_jobs`.
- Locked templates are not touched. Only product selection order changes.

## Optional ideas
- A small "Featured deal" label on campaign products.
- An email or banner warning 3 days before a campaign ends.
