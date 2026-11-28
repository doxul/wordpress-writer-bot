# New template: "Listicle Template 2027"

A new copy of "Listicle Template with 3 Best Products". The current template stays exactly as it is. Only the page layout changes; the writing (intro, product names, descriptions, pros/cons), Amazon search and model choices are reused.

## New post layout

```text
[Intro text]

[Filter bar]  Price: All | Cheap | Inexpensive | Moderate | Expensive | Luxury
              Tags: All | Gifts | Fashion | Food | Tech | ...   Sort: A-Z | Z-A   Search

[Banner: MOST GIFTED]             <- product 1 only
 Product title
 Product image (same size on every card)
 [ Buy on Amazon ]
 ★★★★☆ 4.6  ($$$$$)  (Tag)  (Read Reviews)   <- one row of small pills
 Description
 Pros / Cons (bold paragraphs, as today)

[Banner: BEST BANG FOR YOUR BUCK] <- product 2
[Banner: FUN FOR ANYONE]          <- product 3
 Products 4-10: same card, no banner
```

- The horizontal "Top 3" row and the "10 More" heading are removed; there is one list of 10.
- All cards are the same width, stacked in one column.
- Products keep Amazon's order; the first 3 get the banners.

## Price signs
Taken from Amazon's live price at writing time, shown only as $ signs, never as a figure (fits Amazon's rules):
- under $25 = $, $25-50 = $$, $50-100 = $$$, $100-250 = $$$$, over $250 = $$$$$
- Five signs always show, the filled-in ones are dark, the rest faded (like Gift Rabbit).
- No price from Amazon: the price pill is hidden.

## Rating stars and reviews pill
- Stars show Amazon's star rating (filled, half and empty stars plus the number), like Gift Lab.
- "Read Reviews" is a pill in the same row, linking to the product's Amazon reviews page.
- No rating from Amazon: stars are hidden, the reviews pill still shows.

## Tags
From Amazon's product category (e.g. Toys → Fun, Apparel/Shoes → Fashion, Grocery → Food & Drink, Electronics → Tech, Kitchen/Home → Useful, Books/Arts → Creative, otherwise Gifts). The filter bar shows only the tags present in that post.

## Filters
Price, tag, A-Z sort and search work on the live page with a small built-in script. If WordPress strips the script on a site, the cards still show normally, just without filtering.

## Brand colour (from the Bulk tab colour picker)
Everything uses shades of the one colour you pick, so the page looks consistent:
- Buy on Amazon button: solid brand colour, white or dark text picked automatically so it stays readable (yellow gets dark text).
- Banners (Most Gifted etc.): solid brand colour.
- Stars, filled $ signs, active filter buttons: brand colour (a slightly darker shade if the colour is very light, so stars on white stay visible).
- Pills (price, tag, Read Reviews): very light tint of the colour as background, darker shade for text and border.
- No colour chosen: the template's default colour is used.

## Polish suggestions (included)
- Cards: white, rounded corners, soft thin border and light shadow, same width, equal image box with the photo centred.
- Product number in small text next to the title (#1, #2...).
- One font throughout (the Bulk font picker), clear size steps for title, text and pills.
- Pills wrap neatly on phones; filter bar scrolls sideways on small screens.
- Gentle hover on buttons and pills.

## Where it appears
- Templates page: new template "Listicle Template 2027", with the same settings as the original.
- Bulk page: selectable like the original, with the same DeepInfra model options and font/colour pickers.

## Technical details
- New template type `listicle_2027`; seed a template row copied from the `listicle_top3` one.
- `generate-post`: route `listicle_2027` through the existing listicle_top3 pipeline (same models, Amazon query, product naming, featured-image skip); branch only at HTML assembly into new tested module `generate-post/listicle-2027.ts` with `priceTier(amount)`, `tagFor(productGroup)`, `buildCard(...)`, `buildFilterBar(...)`.
- Read numeric price from `Offers.Listings[0].Price.Amount` (already requested) alongside productGroup.
- `brandPalette(hex)` (tested) derives solid, dark, tint and readable text colours from the picked colour.
- Rating comes from the existing product `rating` field (already passed through); `buildStars(rating)` tested.
- Reviews link: `https://www.amazon.com/product-reviews/{ASIN}?tag=...`.
- Frontend: add type to `src/types`, `Templates.tsx`, `TemplateEditor.tsx`, and treat it like `listicle_top3` in `BulkGenerator.tsx` and `bulkModelSelection.ts` (tests updated).
- `listicle_top3` code paths and output unchanged; tests confirm.
- Verify with one private test post on a site you pick.
