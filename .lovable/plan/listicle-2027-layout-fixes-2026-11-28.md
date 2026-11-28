# Listicle 2027 layout fixes

Only the "listicle template 2027" layout changes. The original 3-best-products template and how products are chosen stay as they are.

## Changes
1. **Filters (like GiftRabbit screenshot)**: a soft tinted box in the brand color with a rounded border. Bold uppercase labels PRICE / TAGS / SORT BY on the left. White outlined pill buttons, with the selected one filled in the brand color. Price options use words (Cheap, Inexpensive, …). Sort has Our order, A–Z, Z–A. A plain rectangular Search box sits at the right of the Sort row.
2. **Top-3 banners (like GiftLab)**: a compact ribbon/tab in the top-left corner of the card that only fits its text ("Most Gifted", "Best Bang For Your Buck", "Fun For Anyone"), instead of a full-width strip.
3. **Dotted divider**: a thin dotted line right below the Buy on Amazon button, before the pills row.
4. **Pills (like GiftRabbit)**: bigger white pills with a light grey outline and dark text. Only the filled $ signs use the brand color; the empty ones are light grey. The category pill gets a small tag icon before its text. The Read Reviews pill matches the same style.
5. **Stars**: always shown. They use the real Amazon rating when Amazon sends one. Otherwise each product gets a steady estimate between 4.3 and 4.8, derived from the product so it doesn't change between runs. Stars are in the brand color and the number is shown next to them.

## Technical details
- All edits are in `supabase/functions/generate-post/listicle-2027.ts`: `build2027FilterBar`, `build2027Styles`, the card builder (banner markup, `.l27-divider`, pill classes, inline SVG tag icon) and `buildStars`.
- New tested helper `estimateRating(asin|name)`: a deterministic hash maps to 4.3–4.8 in steps of 0.1. Used when `p.rating` is missing.
- Update the listicle-2027 tests for the rating range and stability. Deploy `generate-post`, then visually check a sample render.

## Note
Estimated ratings are not Amazon's real scores. Amazon's affiliate rules may treat them as misleading.
