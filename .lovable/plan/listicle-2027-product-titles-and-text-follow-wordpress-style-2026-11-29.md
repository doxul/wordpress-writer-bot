# Listicle 2027: product titles and text follow WordPress styles

## What changes
- Product titles become real H2 headings (today they are H3 with a fixed size of about 21px). The template no longer sets their size, font or line height, so your WordPress theme's H2 settings control them. If you make H2 bigger in WordPress, product titles grow too.
- Product titles get a short underline in your brand color under the heading, like GiftRabbit, with 10px of space below it.
- The "Pros:" / "Cons:" labels stay bold. Their size and font, along with product descriptions and pros/cons list items, become plain paragraph and list text with no fixed size, font, colour or line height. They pick up your WordPress paragraph settings.
- The chosen Bulk font no longer forces itself onto titles and text. It still applies to the card extras (filter bar, top 3 banners, pills, buttons), so those keep their look.
- Kept as-is: left alignment, spacing around the Buy on Amazon button, banners, pills, filters, and the rest of the layout. Titles keep only their left alignment and bottom spacing so the card stays tidy.

## Things to know
- Applies to new posts generated with Listicle 2027. Existing posts keep the old styling until they are generated again.
- Product titles turn into H2s, so each post will have about 30 extra H2 headings. If the post also has a table of contents, product names will appear in it.

## Technical details
- `supabase/functions/generate-post/listicle-2027.ts`:
  - Card title markup `<h3 class="l27-title">` becomes `<h2 class="l27-title">`. The `.l27-title` CSS keeps only `text-align:left;margin:0 0 16px 0;` (no font-size, weight, colour or line height), plus `.l27-title::after{content:"";display:block;width:48px;height:3px;background:<brand accent>;border-radius:2px;margin-top:8px;margin-bottom:10px;}`. The title's own bottom margin becomes 0 so the 10px below the underline is the gap.
  - Description `<p>` tags lose inline styles except margin. The pros/cons label `<p>` keeps `font-weight:700` but drops any size/font, and the `<ul>` drops `line-height`.
  - Change the `.l27-post *` font rule so it applies only to `.l27-filters, .l27-banner, .l27-pill, .l27-stars` and the buttons, not to `h2, p, li`.
- Update the existing tests in the template's test file: titles render as `<h2`, and title/paragraph markup has no font-size.
- Deploy `generate-post`.
