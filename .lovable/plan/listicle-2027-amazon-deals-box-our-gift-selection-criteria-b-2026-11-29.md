# Listicle 2027: Amazon deals box + "Our Gift Selection Criteria" box

## Does Amazon give us sale data?
Yes, partly. Amazon's product feed can return a deal badge for a product (for example "Cyber Monday deal", "Black Friday deal", "Limited time deal"), the deal's end time, and the discount versus the normal price. We don't ask for this data right now, so we'll add it to the existing product searches. That adds no extra Amazon calls.
There is no list of "all sales happening on Amazon right now". We can only see deals on the products we find for each post.

## What gets added to the Listicle 2027 template only
1. **Deals box** (copy of GiftRabbit's "Cyber Monday deals on teen gifts")
   - Placement: right after the intro, before the filter bar and product list.
   - Rounded tinted box. The heading is on the left and the countdown ("Ends in 46h 17m 36s", with digit tiles) is on the right. Below them sits a row of up to 4 small square product tiles, each with an image, a small deal badge and the product name, linking to Amazon with the site's affiliate tag.
   - Heading changes with the deal type: "Cyber Monday deals on {audience} gifts", "Black Friday deals on…", or "Deals on gifts for {audience}" for other sales.
   - Products come from deal-tagged items found during the post's searches. Related deal items that didn't make the main list can also be used.
   - When fewer than 2 products have a live deal, the box is left out of the post.
   - A small script on the page counts down to the latest deal end time and hides the box when the sale is over, so old posts never show an expired sale. If WordPress strips scripts, the box still shows without a countdown.
   - Brand colour applies only to accents (badge and digit tiles). The rest follows the example's neutral look.
2. **"Our Gift Selection Criteria" box** (copy of GiftRabbit's callout)
   - Placement: the very end of the post, after the FAQ.
   - Light background, a thick left side border in the brand colour, and a bold heading line ("Our Gift Selection Criteria") above one paragraph.
   - The paragraph is written per post by the same writer model in one short extra call. It says why the picks suit this recipient and that we check reviews, stock and current availability. If that call fails, a safe fallback paragraph is used.
   - Paragraph text follows WordPress paragraph settings, like the product descriptions do now.

## What stays the same
- The original "Listicle Template with 3 Best Products" and all other templates are not changed.
- Product selection, price bands, filters, cards, ribbons, H2 titles and pills stay as they are.
- Existing posts only get the new boxes when they are regenerated or rewritten.

## Technical details
- `generate-post/index.ts` Amazon request: add `OffersV2.Listings.DealDetails` and `OffersV2.Listings.Price` to Resources. Parse them into `deal: { badge, endTime, savingsPct }` on each product.
- New tested helpers in `generate-post/listicle-2027.ts`:
  - `pickDealItems(products, now)`: keeps live deals only, max 4, needs at least 2, dedupes by ASIN.
  - `dealHeading(badge, audience)`.
  - `renderDealsBox(...)`: inline styles, data-end attribute, small countdown/hide script.
  - `renderCriteriaBox(text, brand)`.
  - `fallbackCriteria(title)`.
- The criteria paragraph uses one Llama 3.1 8B call on DeepInfra, run in parallel with the existing category call so posts take no longer to generate.
- Tests cover deal filtering/expiry, heading choice, box omitted when <2 deals, brand-coloured side border, and fallback text. Then deploy `generate-post` and render a sample.
- Add an AGENTS.md rule for the deals box (data source, minimum 2 items, self-hiding after the sale ends).

## Not verified until a live run
- How many products Amazon actually marks as deals right now (Cyber Monday ends soon). The box will be hidden on posts where Amazon returns too few deals.
