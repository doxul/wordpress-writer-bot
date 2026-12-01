# Listicle 2027: smaller bolder pills and 725px article width

## What changes
- Pill text (Our Rating, price, category, Read Reviews): 13px, weight 500. Pill colour, padding, height and gaps stay the same.
- The product list and each product card become 725px wide (currently 720px), centred.
- Applies to new Listicle 2027 posts only. Existing posts are untouched unless you ask.
- After the fixes, run a 10-post test batch on QTPie from its current keywords with Economy Turbo, published as private, and report the results and cost.

## Technical details
- `supabase/functions/generate-post/listicle-2027.ts`, CSS block:
  - `.l27-pill,.l27-stars`: `font-size:16px;font-weight:400` → `font-size:13px;font-weight:500`.
  - `.l27-pl` and `.l27-stars b`: `font-weight:400` → `500`.
  - `.l27-list` and `.l27-card`: `max-width:720px` → `725px`.
- Run listicle tests, deploy `generate-post`.
