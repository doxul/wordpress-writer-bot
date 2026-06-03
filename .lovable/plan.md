# Add bottom spacing to intro paragraphs (net-worth / article template)

## Goal
Give the intro section in the net-worth article template a 10px bottom margin so the WordPress auto-generated Table of Contents block (and any following element) is visually separated from the intro text.

## Scope
- File: `supabase/functions/generate-post/index.ts`
- Only affects the `article` template's Gutenberg block emission path (intro section).
- No prompt, layout, image, or bio-logic changes.

## Change
In the Gutenberg emission branch (around lines 8906–8949), extend `splitToBlocks` to accept an optional `paragraphExtraStyle` argument that gets appended to every emitted `wp:paragraph` style attribute (preserving existing color/style). Pass `margin-bottom:10px` only when emitting the intro:

```ts
splitToBlocks(introSectionContent, '#2d3748', 'margin-bottom:10px')
```

Implementation detail in `withColor` neighbour (or a new `withExtras` helper): when building each `<p style="...">`, merge `color:#2d3748` and `margin-bottom:10px` without duplicating existing rules.

All other `splitToBlocks` calls (article body, section2) keep current behaviour — no extra margin.

## Why per-paragraph (not a spacer block)
- TOC plugins insert before the first `<h2>`, which sits inside the article body block group. A per-paragraph `margin-bottom` on the intro guarantees visible spacing regardless of where the TOC ends up.
- Avoids adding a new `wp:spacer` block that could be edited/removed inadvertently.

## Verification
1. Bump `BUILD_TAG` in `generate-post` and `bulk-generate` (consistency).
2. Deploy edge functions.
3. Regenerate one net-worth post (e.g. David Beckham), inspect stored `posts.content` for `<p style="...;margin-bottom:10px">` on intro paragraphs only.
4. Confirm on WP front-end that intro sits 10px above the TOC.

## Out of scope
- No changes to other templates (Listicle, Recipe, Info List, Joke, Fashion News).
- No changes to the At-a-Glance, profiles, FAQ, or body block emission.
