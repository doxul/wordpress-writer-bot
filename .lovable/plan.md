# Recipe card: make every heading and text font-size editable in WordPress

## What's broken

Looking at the live published post (reciperummage.com/candied-cranberries-recipe/):

1. **Section title `<h2>`'s** (🥘 Ingredients, 👨‍🍳 Directions, 🔧 Equipment, 📊 Nutrition Facts, 📝 Notes) ARE real `wp-block-heading` blocks now — good — BUT they each have `style="font-size:1.2rem;font-weight:700;color:#333;..."` baked in from `cardHeadingStyle()`. When you change the font-size from the WP toolbar, Gutenberg writes a `has-X-font-size` class or `--wp--preset` variable, but the inline `font-size:1.2rem` wins on CSS specificity → dropdown looks like a no-op.

2. **Recipe-card BODY text** (recipe name "Classic Candied Cranberries", 4.6/5 star caption, tagline paragraph, Prep/Cook/Resting/Total labels and values, Servings/Cuisine/Calories pills, every ingredient bullet, every numbered instruction step, equipment items, nutrition pills, notes prose) is still wrapped in one `wp:html` block per section. The WP font-size dropdown is fully disabled inside `wp:html` blocks. That's why the user sees no control over card text size.

## The fix

Two surgical changes in `supabase/functions/generate-post/index.ts` recipe branch, no design change.

### Change 1 — Strip typography from section-title h2 inline styles

`cardHeadingStyle()` currently emits `font-size`, `font-weight`, `color`, `font-family` inline. Drop those four properties from the heading block's inline style. Keep ONLY the styles that make the heading "stitch" visually to the body strip below it: `background`, `padding`, `margin:0`, `border-left`, `border-right`, `line-height`.

Visual impact: the section titles will inherit the theme's default H2 size (which on most WP themes is bigger than 1.2rem, similar to the editorial look). If you want to keep the current size as a default, we set it via a WP font-size preset class (`has-medium-font-size` or equivalent) on the h2 instead of inline — those classes are designed to be overridden by the dropdown.

### Change 2 — Convert recipe-card body sections from `wp:html` to native blocks

For each card body, swap the giant `wp:html` block for a sequence of native blocks that preserve the design via per-item inline styles (which Gutenberg leaves alone) while exposing every line of text to the font-size dropdown.

**Ingredient sections** (currently one `<div>` with custom `<ul><li>`):
- Group heading ("For the Cranberries") → `wp:heading {level:3}` with NO inline font-size (color/font-weight stays since those don't conflict with the dropdown).
- Each ingredient line → `wp:list-item` inside a `wp:list` block. The colored dot stays as an inline `<span>` at the start of the list-item HTML. Font-size dropdown works on every list-item.

**Instruction section** (currently `<ol class="wprm-recipe-instructions">`):
- Each step → one `wp:list-item` in a single `wp:list {ordered:true}` block. The numbered circle stays as an inline `<span style="...background:#colorAccent;border-radius:50%;...">N</span>` inside the list-item text. Font-size dropdown works per step.

**Equipment section**:
- Each item → `wp:list-item` with the arrow `<span>` preserved inline. Same pattern as ingredients.

**Notes section**:
- Each notes paragraph → `wp:paragraph`. The left-border callout look is preserved by wrapping the paragraphs in a `wp:group` block with the existing callout styling (background, border-left, padding, border-radius) on the group wrapper. Group wrappers don't block per-paragraph font-size.

**Header strip** (image + recipe name + stars + 4.6/602 caption + tagline + 3 action buttons + times row + pills row):
- The image, stars row, action button pills, times-row table, and Servings/Cuisine/Calories pills depend on flex layouts that don't survive being broken into native text blocks. They stay in ONE `wp:html` block.
- BUT the three text pieces inside the header — the recipe-name `<h2>`, the "4.6 from 602 votes" caption, and the tagline `<p>` — are extracted out of that `wp:html` block and emitted as:
  - `wp:heading {level:2}` for the recipe name (no inline font-size → dropdown works)
  - `wp:paragraph` for the rating caption
  - `wp:paragraph` for the tagline
- These three blocks sit between the image row and the times row, both of which remain as `wp:html`. To keep the visual position (image on left, text stack on right) we'd lose the flex column. Acceptable alternative: keep the recipe-name + caption + tagline INSIDE the header `wp:html` (so layout is preserved) and accept that those three pieces stay non-editable from the dropdown. **Recommendation:** keep them in `wp:html` for now — moving them out breaks the side-by-side layout that defines the header. Trade-off is explicit and documented.

**Nutrition pill grid** and **times row**: stay as `wp:html`. These are tabular/grid layouts where per-cell font-size editing makes no design sense; if you want bigger numbers, that's a design change, not a content edit.

### Card border stitching after the conversion

Splitting ingredient/instruction/equipment/nutrition/notes bodies into list/paragraph blocks means the existing `<div style="background:#F8F8F8;padding:32px;border-left;border-right;border-bottom;...">` wrapper goes away. To keep the card's continuous side borders and grey background:

Each converted section is wrapped in a `wp:group` block with the same `background`, `padding`, `border-left:1px solid #E8E8E8`, `border-right:1px solid #E8E8E8`, `border-bottom:1px solid #E8E8E8` baked into the group's style. The last section adds `border-bottom-left-radius:8px;border-bottom-right-radius:8px`. `wp:group` blocks pass font-size controls through to their children — confirmed.

## Files touched

- `supabase/functions/generate-post/index.ts` — recipe branch only (~lines 3060–3340). New helpers: `wpList`, `wpListItem`, `wpGroup`. Update `cardHeadingStyle` to drop typography. Rewrite the per-section block pushes.

## What is NOT changing

- No AI prompt change.
- No recipe data shape, font family, theme colors, image search, YouTube scraper, FAQ, conclusion logic, intro logic.
- No change to listicle, article, infolist, joke, networth, fashion-news templates.
- No change to `publish-post`, `bulk-generate`, or any other edge function.
- Already-published recipe posts (like the candied-cranberries one) won't retroactively become editable. Only newly generated recipes get the new structure.

## Verification

1. Generate a new recipe post.
2. Open in WP editor — confirm each ingredient is its own list-item block (click between two ingredients → "+" inserter appears).
3. Select a section-title heading → bump font-size in toolbar → save → check published page renders at the new size.
4. Select an ingredient list-item → bump font-size → confirm it sticks on the published page.
5. Compare published page side-by-side with the candied-cranberries page: card borders, grey background, bullet dots, numbered circles, notes callout, times row, pills row — all visually identical.
6. Open the candied-cranberries-style page and confirm an Inserter "+" gap appears between every ingredient, every step, and between sections (where ads can be dropped).

## Out of scope

- Making the recipe-name `<h2>`, star rating caption, tagline, times-row labels, and Servings/Cuisine/Calories pills font-size-editable. These stay inside the header `wp:html` to preserve the flex layout. If you want those editable too, that's a follow-up that requires redesigning the header without flex.
- Retroactively fixing already-published recipes.
