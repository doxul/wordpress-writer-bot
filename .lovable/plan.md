# Recipe template: block-per-section restructure

## Goal

Two things at once, without changing the current recipe design or layout one pixel:

1. WordPress font-size dropdown must work on the editable text — including the text inside the recipe card.
2. Every logical section (intro, recipe-card header, ingredients, directions, equipment, nutrition, notes, video, conclusion, FAQ) must be its own Gutenberg block so ads (or any other block) can be inserted between them later.

Today the whole post is sent as raw HTML, so WP loads it as a single Classic/HTML block. Font-size is disabled and there's nowhere to drop an ad between sections.

## The strategy: "block-per-section"

Stop emitting one giant HTML blob. Emit a **sequence of Gutenberg blocks**, choosing the right block type per piece of content:

- **Plain prose** (intro `blogContent`, conclusion, FAQ answers) → real `wp:heading` + `wp:paragraph` blocks. Font-size dropdown works fully.
- **Section titles** inside the recipe card ("🥘 Ingredients", "👨‍🍳 Directions", "🔧 Equipment", "📊 Nutrition Facts", "📝 Notes", "Watch Video…") → promoted out of the styled HTML and emitted as real `wp:heading` blocks. Font-size dropdown works on every section title, including the ones inside the recipe card.
- **Visually-styled section bodies** (header strip with image+title+stars+tagline+buttons, times row, pills row, ingredient bullets, numbered instruction steps, equipment list, nutrition pill grid, notes callout) → stay as `wp:html` blocks so the existing flex layouts, icons, colors, fonts and spacing are byte-for-byte identical.

This is the sweet spot: every place a human reads a sentence is a real text block (font-size works), every place the design depends on custom flex/icon layout stays HTML (design preserved). And because every section is its own top-level block, you can insert an ad — or any other block — between any two sections from the WP editor.

## What gets emitted (in order)

```text
wp:html       Jump buttons strip (3 black pills)
wp:heading    "The Best {topic}"               ← font-size editable
wp:paragraph  blogContent split per paragraph  ← font-size editable on each
wp:html       Recipe card HEADER section
                (image + title + stars + tagline + buttons + times row + pills)
                — single block because of the flex layout
wp:heading    "🥘 Ingredients"                 ← font-size editable
wp:html       Ingredient bullets (styled list with colored dots)
wp:heading    "👨‍🍳 Directions"                 ← font-size editable
wp:html       Numbered instruction steps (styled circles)
wp:heading    "🔧 Equipment"  (only if present) ← font-size editable
wp:html       Equipment list
wp:heading    "📊 Nutrition Facts" (if present) ← font-size editable
wp:html       Nutrition pill grid
wp:heading    "📝 Notes" (if present)           ← font-size editable
wp:html       Notes callout box
wp:html       YouTube video block (if present)
wp:heading    "Watch Video Of How … Works" (if video) ← font-size editable
wp:heading    Conclusion heading (if conclusion prompt) ← font-size editable
wp:paragraph  Conclusion paragraphs              ← font-size editable
wp:heading    "❓ Frequently Asked Questions…" (if FAQ) ← font-size editable
wp:html       FAQ accordion HTML (existing section2Content)
```

Any section can have an ad block dropped immediately before or after it in the WP editor — it's just another top-level block.

## Preserving the rounded-card look

The current recipe card is one big rounded white panel because everything is wrapped in `<div id="wprm-recipe-card" style="border:1px solid #E8E8E8;border-radius:8px;overflow:hidden">`. Splitting that wrapper into separate blocks would lose the outer border/rounding. Fix:

- Apply `border-top-left-radius:8px;border-top-right-radius:8px;border-top:1px solid #E8E8E8` to the **first** card-internal HTML block (header section).
- Apply `border-bottom-left-radius:8px;border-bottom-right-radius:8px` to the **last** card-internal HTML block (whichever of notes/nutrition/equipment/instructions is last).
- Each section already has its own `border-bottom:1px solid #E8E8E8` and matching `padding:32px;background:#F8F8F8` (or `#FFFFFF` for the header). Side borders are added (`border-left`/`border-right`) so the visual seam is identical.

Net effect on rendered page: identical rounded white card with the same internal dividers. Pixel-for-pixel.

## Technical details

**File:** `supabase/functions/generate-post/index.ts` — recipe branch only (`templateType === 'recipe'`, roughly lines 2860–3311).

**New tiny helpers (defined inline in the recipe branch):**

```ts
const wpHeading = (level: 2|3, htmlInside: string) =>
  `<!-- wp:heading {"level":${level}} -->\n<h${level} class="wp-block-heading">${htmlInside}</h${level}>\n<!-- /wp:heading -->`;

const wpParagraph = (htmlInside: string) =>
  `<!-- wp:paragraph -->\n<p>${htmlInside}</p>\n<!-- /wp:paragraph -->`;

const wpHtml = (raw: string) =>
  `<!-- wp:html -->\n${raw}\n<!-- /wp:html -->`;

// Split a prose blob into paragraphs and emit each as wp:paragraph.
// Strips any pre-existing <p> wrappers, splits on blank lines, escapes nothing
// (content is already trusted markdown→html from generateWithAI).
const wpProseBlocks = (prose: string) => /* … */;
```

**Changes to the assembly:**

- `fullContent` becomes an array of block strings joined with `\n\n` instead of concatenated raw HTML.
- The "The Best {topic}" `<h2>` (line 3130) → `wpHeading(2, …)`.
- `blogContent` (line 3133) → `wpProseBlocks(blogContent)`.
- The recipe card wrapper open/close (lines 3151, 3266) is removed. Instead, the **header section** (lines 3153–3181) is one `wpHtml(...)` with rounded-top + side borders baked into its own style.
- Each subsequent section (ingredients 3184, instructions 3187, equipment 3191, nutrition 3196, notes 3263):
  - Its `<h2 class="wprm-recipe-header">` is extracted and emitted as `wpHeading(2, '<span style="color:…">…</span>Title')` — the emoji/icon span is preserved inside the heading so the visual style of the title is unchanged.
  - The remaining body (the list / pill grid / callout) is emitted as `wpHtml(...)` with the existing inline styles plus the section-container styles (padding, background, border-bottom, side borders) merged onto its outermost div.
- The **last** card-internal HTML block is detected (notes → else nutrition → else equipment → else instructions) and gets `border-bottom-left-radius:8px;border-bottom-right-radius:8px` added.
- YouTube section (line 3271): split into a `wpHeading` for the "Watch Video…" title and a `wpHtml` for the iframe.
- Conclusion (line 3280): becomes `wpProseBlocks(cleanConclusion)`. If the conclusion's first line is a heading-shaped line, emit it as `wpHeading(2, …)`.
- FAQ (line 3291): split the `❓ Frequently Asked Questions…` `<h2>` into `wpHeading(2, …)`, then the existing `section2Content` (which is already FAQ accordion HTML) as `wpHtml(...)`.
- Final wrapper `<div class="wprm-recipe-post" …>` (line 3294) is removed — that outer wrapper only set `line-height:1.8;text-align:left`. Equivalent styling is baked into the prose/heading blocks via the typography in `wp-block-heading` / `p` defaults (WP themes already apply this). If any spacing regression appears in QA, we'll add a tiny `wp:group` wrapper instead, but only as a last resort.

**What is NOT changing:**

- No change to `recipePrompt`, `contentPrompt`, `conclusionPrompt`, `section2Prompt`, `recipeDataPrompt`, or any AI prompt.
- No change to recipe data shape, fonts, colors, theme color, font family, ingredient/instruction/equipment/nutrition/notes data flow.
- No change to YouTube scraper, image search/hot-link, or featured image logic.
- No change to the listicle, article, infolist, joke, networth, or fashion-news templates.
- No change to `publish-post`, `bulk-generate`, or any other edge function.

## Verification

1. Generate a new recipe post end-to-end. WP receives HTML containing `<!-- wp:heading -->`, `<!-- wp:paragraph -->`, `<!-- wp:html -->` markers in the order above.
2. Open the post in WP block editor:
   - Confirm each recipe-card section appears as a separate selectable block in the block list.
   - Select the "🥘 Ingredients" heading → font-size dropdown is enabled → bump it → save → confirm the larger size renders on the published page.
   - Select an intro paragraph → font-size dropdown enabled → confirm it saves and renders.
   - Confirm an Ad/Block inserter "+" appears between every recipe section.
3. Side-by-side compare the published page against a recent existing recipe post: header strip, image position, stars, tagline width, button pills, prep/cook/resting/total row, servings/course/cuisine/calories pills, ingredient bullet dots, instruction numbered circles, equipment arrows, nutrition pills, notes left-border callout, YouTube embed, FAQ accordion — all must look identical.
4. Inspect rendered HTML: rounded outer card border is intact (top-rounded on header, bottom-rounded on the last card section, continuous side borders).

## Out of scope

- Retroactively converting already-published recipe posts. Only newly generated recipes get block structure.
- Letting users change font-size on ingredient bullets / numbered steps / pills directly — those stay HTML to preserve the design. Section titles above them are font-size editable, which is the practical lever.
- Any non-recipe template.
