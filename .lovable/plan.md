Root issue:

The fried-fish post is still using the old recipe-card HTML. In its published HTML, Ingredients/Directions/Equipment/Notes are plain `<div>`, `<ul>`, `<ol>`, and `<span>` markup with inline `font-size:0.95rem`, not native Gutenberg block comments like `<!-- wp:list -->`, `<!-- wp:list-item -->`, `<!-- wp:paragraph -->`, or `<!-- wp:group -->`. That means WordPress treats those sections as HTML, so typography controls cannot target the individual text.

Why this happened:

The current `generate-post` code already contains part of the intended native-block refactor, but the live fried-fish post was generated from the older deployed/output version. Also, even in the current code, some inline styles and wrapper choices can still make WordPress preserve content as custom HTML or prevent clean typography overrides.

Plan to fix:

1. Update the recipe generator only
   - Keep changes limited to `supabase/functions/generate-post/index.ts` recipe branch.
   - Do not change AI prompts, recipe layout, other templates, image handling, or publishing logic.

2. Make Ingredients fully native Gutenberg blocks
   - Ingredient group names become `wp:heading` level 3.
   - Ingredient rows become real `wp:list` / `wp:list-item` blocks.
   - Keep only the visual dot marker as inline span.
   - Remove all inline `font-size` from actual ingredient text.

3. Make Directions fully native Gutenberg blocks
   - Directions become an ordered `wp:list` with individual `wp:list-item` blocks.
   - Keep the numbered circle as inline span.
   - Remove inline `font-size` from the instruction text itself.

4. Make Equipment fully native Gutenberg blocks
   - Equipment becomes a real `wp:list` / `wp:list-item` block.
   - Keep the arrow marker as inline span.
   - Remove inline `font-size` from equipment text.

5. Make Notes native paragraphs/lists
   - Notes become `wp:paragraph` and/or `wp:list` blocks inside a styled `wp:group` callout.
   - Remove note-body inline `font-size` so WordPress typography controls can win.

6. Keep the visual card design intact
   - Preserve grey card backgrounds, side borders, padding, accent dots/circles/arrows, and bottom radius using `wp:group` wrappers and non-typography styles.
   - Section H2 headings keep the card strip styling but no inline font-size/font-family/font-weight/color.

7. Leave intentionally non-editable layout fragments alone for now
   - Header flex layout, time grid, action buttons, and nutrition pill grid can remain HTML because they are layout widgets, not prose sections.
   - If you later want those typography controls too, that should be a separate header/grid redesign.

8. Verify output structure
   - Inspect the generated template string locally for recipe sections and confirm it contains native Gutenberg block markers around Ingredients, Directions, Equipment, and Notes.
   - Confirm no old section body classes like `wprm-recipe-ingredient`, `wprm-recipe-instruction-text`, or `wprm-recipe-equipment-item` remain in the recipe section output.

Important note:

Existing WordPress posts, including `fried-fish-recipe`, will not change automatically. The fix applies to newly generated recipes. To fix that exact live URL, it must be regenerated/republished after the generator is corrected.