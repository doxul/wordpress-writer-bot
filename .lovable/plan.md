## Goal

On generated recipe posts (e.g. `reciperummage.com/great-northern-beans-recipe/`):
1. Remove the theme's default black bullets in **Ingredients** and **Equipment** (keep the colored circle/arrow we already inject).
2. Remove the theme's default black numbering in **Directions** (keep our custom numbered circle).
3. Remove the visible white gap between Ingredients → Directions → Equipment → Nutrition → Notes so they read as one continuous card.

All changes are in the recipe rendering path of `supabase/functions/generate-post/index.ts`. The recipe template itself, prompts, and JSON schema are **not** touched. No other templates are affected.

## Changes

### 1. Strip theme bullets/numbers on recipe lists

In the Gutenberg helpers around line 3107–3113, extend `wpListItem` and `wpList` to accept an optional `plain` flag that injects inline CSS to disable list markers:

- `<ul>` / `<ol>` gets `style="list-style:none;margin:0;padding:0;"`
- `<li>` gets `style="list-style:none;margin:0 0 8px 0;padding:0;display:flex;align-items:flex-start;gap:0;"`

This neutralizes whatever bullet/number style the WordPress theme is applying (the black dots / black "1." prefixes seen on the live post) while preserving our custom `dotSpan` (Ingredients), `stepCircleSpan` (Directions), and `arrowSpan` (Equipment) prefixes already concatenated inside each `<li>`.

Call the helpers with `plain: true` in the three places that build the recipe card body:
- Ingredients block (line ~3292–3293)
- Directions ordered list (line ~3301–3302)
- Equipment list (line ~3309–3310)

Notes lists (`renderList` inside `normalizeNotes`) keep their existing styling — they already use a callout box, not the recipe card grid.

### 2. Merge sections visually into one card

The white gap between sections comes from two sources:
- Default Gutenberg block margins between the section `h2` and the following `wp:group`.
- `padding-top:8px` on the group + `padding:24px 32px 8px` on the heading creates a stripe of background that, combined with theme block-margins, reads as whitespace.

Fix in two small edits:

a. **`cardHeadingStyle`** (line ~3148): add `margin:0;` (currently `margin:0` is implicit via h2 default — make it explicit) and reduce bottom padding to `0` so the heading sits flush against the group below. New value:
```
background:${bg};padding:24px 32px 12px 32px;margin:0;${cardSide}line-height:1.3;
```

b. **`wpGroup`** (line ~3118–3121): add `margin-top:0;margin-bottom:0;` to `styleAttr` and to the block JSON spacing so adjacent sections butt directly against each other with no inter-block gap. Keep the bottom border + bottom radius on the LAST section only (already handled via `lastCardKey` / `radiusStyle`).

c. **Header card** (line ~3253): change `margin:40px 0 0 0` → keep (top spacing above the card is desired); the header already has `overflow:hidden` and top radius. No change to bottom — it flows directly into Ingredients heading which now has `margin:0`.

Result: header → ingredients → directions → equipment → nutrition → notes render as a single continuous bordered card with no white strips between, matching the recipe-card style the user wants.

## Out of scope

- Recipe prompt / JSON schema / model selection
- Other templates (Listicle, Article, Joke, Info List, Fashion News)
- WordPress theme CSS on reciperummage.com itself
- Existing published posts (only newly generated posts will use the fix; user can republish if they want old posts updated)

## Files

- `supabase/functions/generate-post/index.ts` — three small edits in the recipe rendering section (~lines 3107–3149 and call sites 3292, 3301, 3309).
