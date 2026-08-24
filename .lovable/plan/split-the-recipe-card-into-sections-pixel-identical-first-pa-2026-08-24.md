# Split the recipe card into sections (pixel-identical first pass)

On `cream-of-mushroom-chicken-thigh-recipe`, the post is now 24 blocks — but one of them is the recipe card: a single 26 KB `<div id="wprm-recipe-card">` holding every section. Its direct children are already clean section boundaries:

```text
wprm-recipe-card
├─ header (title, meta, image)
├─ times-container
├─ ingredients-container   (+ ingredient groups)
├─ instructions-container  (+ 6 instruction steps)
├─ equipment-container
├─ nutrition-section
└─ notes-container
```

## What changes

The converter learns to descend into a "section container" — an element whose direct children are each substantial, self-contained sections — instead of dumping the whole thing into one `wp:html` block. For the recipe card it emits:

- a `wp:group` block whose wrapper is the original `<div id="wprm-recipe-card" …>` with its exact classes and inline styles, and
- one `wp:html` block per section inside it (header, times, ingredients, instructions, equipment, nutrition, notes), each byte-identical to its current markup.

Result: the rendered DOM is unchanged — same single card, same frame, same styles — but the card becomes ~8 individually editable blocks in the WordPress editor instead of one opaque HTML lump. Instruction steps and ingredient groups stay inside their section block (splitting those too would be the "ad slots inside the card" step you deferred).

Detection is generic, not recipe-specific: a `div` qualifies as a section container when it has 3 or more element children, each at least ~150 bytes, and none of them is bare inline text. That also splits similar wrapped structures (FAQ accordions, comparison panels) on other posts, while leaving small styled boxes untouched.

The existing `assertLossless` guard still runs, so any post whose visible text, image set or `<style>` count would change is skipped rather than saved.

## Verify on this one post

The single-post tool needs to be able to re-run a post that already carries the `BLOCKIFIED-V1` marker. I'll add an optional "force re-run" behaviour to the single-post path only: when a post URL is submitted explicitly, the already-blockified check is bypassed and the post is rebuilt from its current content. The bulk run keeps skipping converted posts as before.

Then: re-run the recipe URL, confirm blocks go from 24 to ~31, and check the live page and the WP editor before you start the full run.

## Technical notes

- `supabase/functions/blockify-posts/blockify.ts`: add `isSectionContainer()` + a `wpGroupBlock()` emitter used from `nodeToBlocks` before the catch-all `wp:html` fallback; add `wp-block-group` to the wrapper's class list (WordPress requires it for group blocks and it carries no styles of its own here).
- Re-blockify needs to strip the previous `MARKER` and existing `<!-- wp: … -->` comments before re-parsing so a second pass is clean; add a small `stripBlockComments()` used only on the force path.
- `supabase/functions/blockify-posts/index.ts`: `blockifyOnePost` accepts `force` (always true from the UI button) and unwraps previously blockified content.
- No change to layout, styling, copy, images, or how new posts are generated.
