## Goal

Match the dadjokes.org card styling: a colored vertical line on the left edge of each joke card, plus a more pronounced (darker) drop shadow than what's currently rendering.

## Changes

In both `supabase/functions/republish-posts/index.ts` and `supabase/functions/generate-post/index.ts`, update the `.jf-card` styling in two places (the inline `style` on each `<article>` and the `.jf-jokes-container .jf-card` rule in the `<style>` block):

1. **Left border accent** — add a 4px solid blue left border using the existing brand color:
   - `border-left: 4px solid #2D7FF9`
   - Adjust left padding so content doesn't shift (e.g. `padding: 18px 24px 18px 20px`)
   - Remove the current `border:0 !important;` override on the left side — replace with `border:0 !important; border-left: 4px solid #2D7FF9 !important;` in the style block so WP themes can't strip it.

2. **Darker, more visible shadow** — replace the current layered shadow with stronger values:
   - From: `0 6px 20px -2px rgba(15,23,42,0.12), 0 2px 6px -1px rgba(15,23,42,0.08)`
   - To:   `0 10px 28px -4px rgba(15, 23, 42, 0.22), 0 4px 10px -2px rgba(15, 23, 42, 0.14)`
   - This roughly doubles the shadow opacity and increases the spread, matching the depth seen on dadjokes.org while staying clean.

No other styles change. Container stays transparent. Vote column, score color, reveal button, and script are untouched.

## Apply to live posts

After deploy, click **Republish** on the joke posts (e.g. `bad-dad-jokes`, `fat-jokes`) so the new border and shadow are re-rendered into WordPress HTML. Existing live HTML won't update on its own.

## Files

- `supabase/functions/republish-posts/index.ts`
- `supabase/functions/generate-post/index.ts`
