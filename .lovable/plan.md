## Goal

Make paragraph text and heading sizes in Article / Net Worth / Info List posts controllable by the WordPress customizer. Do NOT change any colors, backgrounds, gradients, borders, padding, or the "At a Glance" header color scheme. Recipe and Joke templates are untouched.

## Why customizer changes do nothing today

The template hardcodes inline `font-size` (and `font-weight`) on the prose wrapper and on headings. Inline styles override the theme's customizer CSS, so size changes have no effect.

## Edits — `supabase/functions/generate-post/index.ts`

For each of the inline `style="..."` blocks below, remove ONLY:
- `font-size`
- `font-weight`
- `line-height` (so larger text isn't visually crushed)

Keep everything else exactly as-is: `color`, `background`, `border`, `border-radius`, `padding`, `margin`, `display`, gradients, etc.

Specific targets (line numbers approximate, will re-verify before editing):

1. Outer prose wrapper (~3594): drop `font-size: 1.05rem; line-height: 1.8;`. Keep `color: #2d3748`.
2. Paragraph wrappers in Article body (~3485, 3526): drop `line-height`. Keep margins/color.
3. TOC `<h3>` (~3496): drop `font-size`, `font-weight`. Keep color/text-transform/letter-spacing.
4. FAQ block `<h2>` (~3555, 3566), `<h4>` (~3561), `<p>` (~3562): drop `font-size`, `font-weight`, `line-height`. Keep colors.
5. Conclusion `<h2>` (~3580) + body div (~3581): drop `font-size`, `font-weight`, `line-height`. Keep colors.
6. Estimated Net Worth callout (~6694, 6695): drop `font-size`, `font-weight` from `<h5>` and the figure `<p>`. Wrap the figure in `<strong>` so it stays emphasized without a fixed size. Keep gradient/background/color.
7. "At a Glance" `<h2>` (~7104): drop `font-size`, `font-weight`. KEEP `background: articleThemeColor`, `color: #fff`, padding, border, border-radius (the colored bar stays exactly the same).
8. Glance table `<td>` (~7101): drop `font-weight`. Keep colors, padding, borders.
9. Profiles `<h2>` (~7147) and FAQ-about `<h2>` (~7163): drop `font-size`, `font-weight`. Keep background/color of the colored bar.
10. Social label spans (~7143): drop `font-size`, `font-weight`. Keep color.

Not touched:
- Featured `<img class="hotlinked-featured">` styling.
- Recipe (WPRM) template — locked widget.
- Joke cards — locked widget.
- Listicle / product comparison styling (no customizer requirement raised).
- Fashion News template.
- Any `color`, `background`, `border`, `padding`, `margin`, `gradient`, or theme-color logic anywhere.

## Verification

1. Regenerate one Net Worth post (e.g., Tom Cruise) and republish.
2. In WP Customizer, change body font size and H2 size. Confirm H2s, FAQ headings, conclusion, and paragraphs scale. Confirm the "At a Glance" colored bar still looks identical (same color, same padding) — only its text size scales.
3. Confirm Recipe and Joke posts look unchanged.

## Memory update

Update the Article Templates memory: in the Article / Net Worth / Info List pipeline, prose and headings carry no inline `font-size`, `font-weight`, or `line-height` — those are controlled by the WP theme/customizer. All colors, backgrounds, and chrome remain inline as before.
