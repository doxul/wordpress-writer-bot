## Goal

Make the individual joke card shadows more visible (larger spread, slightly stronger) while keeping a clean, minimal look.

## Change

In both `supabase/functions/republish-posts/index.ts` and `supabase/functions/generate-post/index.ts`, update the shadow used in two places (the inline `style` on each `<article class="jf-card">` and the `.jf-jokes-container .jf-card` rule in the `<style>` block):

- From: `box-shadow: 0 2px 8px rgba(0,0,0,0.08)`
- To:   `box-shadow: 0 6px 20px -2px rgba(15, 23, 42, 0.12), 0 2px 6px -1px rgba(15, 23, 42, 0.08)`

This layered shadow gives a wider, softer halo (more visible spread) plus a subtle close shadow for definition — still minimal, no border, no color tint.

No other styles change. Container stays transparent. Vote column, score color, reveal button, and script are untouched.

## Apply to live posts

After deploy, click Republish on the joke posts (e.g. `bad-dad-jokes`, `fat-jokes`) so the new shadow is re-rendered into the WordPress HTML.

## Files

- `supabase/functions/republish-posts/index.ts`
- `supabase/functions/generate-post/index.ts`
