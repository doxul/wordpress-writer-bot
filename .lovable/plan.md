## Problem

On https://www.bodyscapesstudio.com/best-rated-yoga-mat/ the intro paragraph and product description text both render at fixed sizes (~17px and 16px) because the Listicle template hardcodes inline `font-size`, `color`, and `line-height` styles. This overrides the WordPress theme's typography.

Source: `supabase/functions/generate-post/index.ts`

- **Line 4983 — intro wrapper**:
  ```html
  <div style="font-size: 1.05rem; line-height: 1.8; color: #2d3748; margin-bottom: 30px;">
  ```
- **Line 4941 — product description wrapper**:
  ```html
  <div style="color: #4a5568; line-height: 1.8; font-size: 1rem; margin-bottom: 20px;">
  ```

## Fix

Remove font-size (and color) overrides from these two wrappers so the WordPress theme controls typography. Keep only structural/spacing styles.

### Changes

**1. Intro wrapper (line 4983)** — change to:
```html
<div style="margin-bottom: 30px;">
```
(Drop `font-size`, `line-height`, `color`. WP theme handles all three.)

**2. Product description wrapper (line 4941)** — change to:
```html
<div style="margin-bottom: 20px;">
```
(Drop `font-size`, `line-height`, `color`.)

**3. Inner `<p>` tags inside the description (line 4941)** — keep `style="margin: 0 0 15px 0;"` for paragraph spacing only. No font changes.

### What's NOT changing

- Product card container, image column, title `<h3>`, "Buy on Amazon" button, the H2 "Top 10 ..." heading — all left as-is. The user only flagged the intro and product description text.
- All other templates (Recipe, Article, Joke, Info List) — untouched.
- Mobile responsive styles — untouched.
- Prompts and AI logic — untouched.

### Lock note

Listicle template is marked LOCKED in project memory. This change is being made with explicit user approval (this request).

### Files touched

- `supabase/functions/generate-post/index.ts` — 2 line edits

### Verification

- Deploy `generate-post`
- Generate a fresh listicle post and inspect the source: confirm the intro and product description divs no longer carry `font-size`/`color`/`line-height` inline styles.
- Existing already-published posts won't change retroactively (would need a republish).
