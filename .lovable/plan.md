# Fix joke card visuals in WordPress: shadows, vote icon colors, spacing

## Diagnosis

The screenshot shows the OLD design: colored left border (red/blue), gray outline thumb icons, and a tall vote column. Two things are happening:

1. **Old posts won't update.** Cards rendered before the last deploy keep the previous HTML. Only newly generated posts pick up the new white-card / shadow / colored-icon code. We should confirm the screenshot is from a post generated AFTER the last update — if it's older, regenerating it will already match dadjokes.org.
2. **WordPress likely strips `style=""` attributes** from SVG `<path>` and child elements via the editor / theme sanitizer. That's why the thumbs render gray (no `fill`) and the shadow / no-border styles can disappear depending on theme. The current SVGs use `fill="currentColor"` driven by an inline `style` on the `<button>` — if WP strips those styles, the icons fall back to default browser color.

## Fix (joke template only — `renderJokesHtml` in `supabase/functions/generate-post/index.ts`)

1. **Hard-code colors directly on the SVG**, not via `currentColor`:
   - Up arrow: `<svg fill="#2D7FF9" ...>` and `<path fill="#2D7FF9" .../>`
   - Down arrow: `<svg fill="#F47C7C" ...>` and `<path fill="#F47C7C" .../>`
   - This survives WP attribute stripping because `fill` is a real SVG attribute, not a CSS style.
   - The reveal-script's vote-toggle dimming will set `fill` directly on the `<svg>` element instead of `style.color`.

2. **Tighten vote column**:
   - Drop the column `gap` from 6px to 2px.
   - Remove the vertical padding around the score so up + score + down sit close together (matches dadjokes.org).
   - Reduce icon button padding from 2px → 0.

3. **Force the shadow + white background to win against WP theme CSS**:
   - Add a small `<style>` block at the top of the rendered HTML scoped to `.jf-card` with `!important` for `box-shadow`, `background`, `border`, `border-radius`, so theme rules can't override.
   - Explicitly set `border: 0 !important` on `.jf-card` to kill any leftover left-border from theme defaults.

4. **No prompt or generation logic changes.** Pure rendering tweak.

## Files

- `supabase/functions/generate-post/index.ts` — only `renderJokesHtml` (and its inline `<script>` to flip `fill` instead of `color`).

## Out of scope

Other templates, AI prompts, vote storage, fonts, dedup, scheduling.

## After deploy

Generate a NEW joke post to verify. Old posts retain their old HTML — they'd need to be republished/regenerated to pick up the new look.
