## Plan

1. **Confirm this post is still using the old recipe renderer**
   - The published HTML for `hummus-recipe-without-tahini` still contains the old values:
     - `padding:24px 32px 8px 32px`
     - group `padding-top:8px`
     - normal `<ul class="wp-block-list">` / `<ol class="wp-block-list">` with unstyled `<li>` tags
   - That means the already-published post did not include the latest hardening code, or the bulk worker generated it with an older function version.

2. **Make the renderer impossible for WordPress/theme CSS to override**
   - Move the recipe sections into the same recipe-card wrapper instead of closing `#wprm-recipe-card` before Ingredients/Directions/Equipment.
   - Put the scoped `<style>` inside the recipe card itself.
   - Use raw HTML lists for Ingredients, Directions, and Equipment with:
     - `list-style:none !important`
     - `padding-left:0 !important`
     - hidden `::marker`
     - flex-aligned custom theme dots / numbered circles only

3. **Remove the visible gaps between card sections at the source**
   - Keep headings and body groups as one continuous card stack.
   - Force heading/group margins to `0` and remove the old top padding.
   - Keep only the intended internal padding so the card reads as one connected section.

4. **Verification**
   - After implementation, generate or republish one recipe and inspect the published HTML for:
     - no `wp-block-list` in Ingredients/Directions/Equipment
     - no old `padding:24px 32px 8px 32px`
     - no group `padding-top:8px`
     - the scoped CSS present inside the recipe card

## Technical details

- File to update: `supabase/functions/generate-post/index.ts`
- Scope: recipe template only.
- Existing published posts will not change unless they are republished/regenerated; this fix applies to new output and republished posts.