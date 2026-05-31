I checked the latest live post and it is still being published with the old recipe markup:

- Section headings still have `padding:24px 32px 8px 32px`
- Groups still have `padding-top:8px` / `padding-bottom:32px`
- Ingredients, Directions, and Equipment are still normal Gutenberg `<ul class="wp-block-list">` / `<ol class="wp-block-list">` lists, so the WordPress theme keeps adding bullets/numbers
- The current source file already contains newer code, which means the deployed/running generator is likely still using an older deployed function version or another publish path is reserializing the blocks

Plan:

1. Make the recipe card sections plain HTML instead of Gutenberg heading/group/list blocks
   - Render Ingredients, Directions, Equipment, Nutrition, and Notes inside one `wp:html` recipe-card block.
   - This prevents WordPress from converting them back into `wp-block-list` and restoring bullets.

2. Remove the old spacing at the source
   - Replace the heading/group pair pattern with direct `<section>` rows inside the recipe card.
   - Use `margin:0`, no top gaps, and controlled internal padding only.

3. Keep the visible custom markers only
   - Ingredients: custom colored dot span only.
   - Directions: custom numbered circle only.
   - Equipment: custom arrow only.
   - Add inline `list-style:none !important` on every `<ul>`, `<ol>`, and `<li>` as a fallback.

4. Add a deployment-safe version marker
   - Add a small HTML comment/version marker inside the generated recipe card so we can confirm future published posts are using the corrected deployed function.

5. Verify after implementation
   - Check source for no old recipe values in the active recipe section.
   - Generate/republish a recipe and inspect the live/published HTML for:
     - no `wp-block-list` in recipe card lists
     - no `padding:24px 32px 8px 32px`
     - no `padding-top:8px`
     - the new version marker present