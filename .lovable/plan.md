# New template: "Listicle Template with 3 Best Products"

## What you get
A new template, separate from the current Listicle Template (which stays exactly as it is). Posts made with it look like the current listicle, plus a "Top 3 Picks" section like the machinerywise.com example:

```text
Intro paragraphs
[Table of Contents — added by your site's TOC plugin, as today]
Top 3 Picks of the Best {topic}
 ┌──────────┐ ┌──────────┐ ┌──────────┐
 │  photo   │ │  photo   │ │  photo   │
 │  title   │ │  title   │ │  title   │
 │  9.6/10  │ │  9.4/10  │ │  9.2/10  │
 │Editor's Pick│Best Overall│ Also Good │
 │[Buy at Amazon]  ...        ...      │
 └──────────┘ └──────────┘ └──────────┘
Top 10 {topic} in 2026
 1. Product title
    [Amazon photo, centered]
    [Buy at Amazon]
    Short description paragraph
    Pros:  • ... • ... • ...
    Cons:  • ... • ...
    Longer description paragraph
 2. ... (same for all 10)
```

## New product layout (this new template only)
- Each of the 10 products: title, Amazon photo on top, Buy at Amazon button, a short description (1 paragraph), Pros (3-4 points), Cons (2 points), then a longer description (2-3 paragraphs).
- Both descriptions and the pros/cons are written by the AI in the same request, so cost barely changes. If the AI's pros/cons can't be read, the product still shows without them rather than failing.
- The original Listicle Template keeps its current side-by-side layout, since it is locked.

- The 3 cards are the 3 most expensive of the 10 products, using Amazon prices (no extra lookups or AI cost).
- Order: Editor's Pick (2nd most expensive) on the left, Best Overall (most expensive) in the middle, Also Good (3rd most expensive) on the right. On phones, Best Overall shows first.
- If a product has no price from Amazon, it is ranked after priced ones; if none have prices, the first 3 in the list are used.
- Badges: Best Overall, Editor's Pick, Also Good. Scores are fixed display values (9.6, 9.4, 9.2) since we don't have real ratings — tell me if you'd prefer no scores.
- Desktop: 3 cards side by side. Phone: cards become a swipeable slider (one card at a time), like the example.
- Same pink Buy button style and Amazon affiliate links as the current listicle.

## Where it appears
- Templates page: a new "Listicle Template with 3 Best Products" card, with the same intro and product prompts copied from the current listicle (you can edit them).
- Template type dropdown gets a new option for it, and it works in single posts and Bulk runs.

## Technical details
- New template type `listicle_top3` in `src/types/index.ts`, default template added in `src/stores/appStore.ts`, option in `TemplateEditor.tsx`, badge color in `Templates.tsx`.
- `generate-post`: `listicle_top3` runs the existing listicle flow unchanged; only at final assembly a `buildTop3Section(keptResults)` HTML block (inline styles + CSS scroll-snap for mobile, no JS) is inserted between intro and the "Top N" H2. Helper in its own small file with a test (3 cards, correct badges, order).
- For `listicle_top3`, the batched product-description request also asks for `short`, `long`, `pros[]`, `cons[]` JSON per product; a `buildTop3ProductBlock` helper renders the stacked layout and a `pickTop3ByPrice` helper (tested: top 3 by price, most expensive centered, missing-price fallback) (tested: order, pros/cons lists, missing pros/cons fallback).
- Bulk/other places that check `type === 'listicle'` will also accept `listicle_top3`.
- If the `posts`/templates table restricts template type values, a migration adds the new value.
- Existing Listicle template code paths and prompts are not modified.
