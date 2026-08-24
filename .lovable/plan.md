# Fix the recipe times row layout after blockify

## What broke

The times row (Prep Time / Cook Time / Resting Time / Total Time) used to sit side by side in one horizontal strip. After the recipe card was split into sections, its wrapper div is now a WordPress group block and the converter appended a `wp-block-group` class to it:

```text
<div class="wprm-recipe-times-container wp-block-group" style="display:flex;flex-wrap:wrap;...">
```

The theme's `.wp-block-group` styles override the wrapper's flex layout, so the four time cells stack vertically instead of forming a row. The stored inner HTML is otherwise unchanged.

## Fix

Two changes in the blockify converter, so every future run (single post and the Blockify button) produces the correct layout:

1. Stop injecting the `wp-block-group` class. The group wrapper keeps the original div's classes and inline styles byte-for-byte, so themed layout (flex rows, borders, gaps) renders exactly as before splitting.
2. Do not split containers that are themselves layout rows. Any wrapper whose inline style or class implies a horizontal layout (`display:flex`, `display:grid`, `display:table`) stays a single `wp:html` block instead of becoming a group of per-child blocks. These rows are small, hold no ad-worthy space, and are the only places where re-wrapping can disturb layout. Ingredients, instructions, equipment, nutrition and notes sections still split normally.

## Re-apply to the already-converted post

Re-run Blockify on `cream-of-mushroom-chicken-thigh-recipe` with force enabled. It strips the previous block comments, rebuilds from the plain HTML, and writes the corrected version — after which the times strip is horizontal again and the visible markup is verified identical to the pre-blockify HTML.

## Verification

- Local conversion test against the stored post content: assert no `wp-block-group` class is added anywhere and the times container remains one block.
- Refetch the live page after the re-run and confirm the times row renders as a single horizontal strip.

## Files

- `supabase/functions/blockify-posts/blockify.ts` — remove class injection in `wpGroupBlock`, add the layout-row guard to `isSectionContainer`.
- Redeploy `blockify-posts`, then force re-run the single post.
