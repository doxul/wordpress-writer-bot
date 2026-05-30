# Let WordPress editor control font sizes in the recipe template

## What's blocking editor font-size today

The recipe template hard-codes `font-size` in inline `style` attributes on the editor-controlled prose wrappers in `supabase/functions/generate-post/index.ts`. Inline styles win over WP editor controls, so changing font sizes from the WP block editor has no visible effect.

## What I'll change

I'll **only remove the `font-size` declaration** from five inline styles — nothing else. All other properties on those same elements (color, line-height, margins, padding, font-family, background, etc.) and every other part of the template stay exactly as-is.

| # | Element | Current inline `font-size` | After |
|---|---------|---------------------------|-------|
| 1 | `<h2>The Best {topic}</h2>` (heading above blog) | `1.6rem` | removed |
| 2 | `<div class="wprm-recipe-blog-content">` wrapper | `1.05rem` | removed |
| 3 | `<div class="wprm-recipe-conclusion">` wrapper | `1.05rem` | removed |
| 4 | `<h2 class="wprm-recipe-faq-title">` heading | `1.5rem` | removed |
| 5 | Outer `<div class="wprm-recipe-post">` wrapper | `1.05rem` | removed |

These five wrap the editable prose and headings the user writes/edits in the WP editor (intro blog, "The Best …" heading, conclusion paragraph, FAQ heading, and the post-wide wrapper that cascades into them). With the inline `font-size` gone, the editor's font-size dropdown / block typography panel takes effect for body text and headings.

## What I am NOT changing

- Recipe card internals: ingredient list, instructions, equipment, nutrition, notes, video section, jump buttons — their `font-size`, structure, colors, fonts, and backgrounds remain identical.
- No prompt, recipe data, color, theme, font-family, layout, spacing, or behavior changes.
- No other templates touched.

## Verify after build

1. Generate a recipe post and confirm it visually looks identical (recipe card unchanged).
2. In the WP block editor, select an intro paragraph or the "The Best …" heading and change font size — the change should now be visible on the published page.
