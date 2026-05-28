## Problem

The Lovable preview shows a gray screen with a tiny broken-image icon. This is the preview iframe's "render failed" placeholder, not an `<img>` in the app.

Dev-server log shows the real error:

```
[vite:css] @import must precede all other statements
  (besides @charset or empty @layer)
3 |  @tailwind utilities;
5 |  @import url('https://fonts.googleapis.com/.../Inter...');
```

CSS spec requires `@import` rules to appear before any other rules. The Google Fonts import currently sits after the `@tailwind` directives, so Vite rejects the stylesheet, no CSS is served, the app fails to mount, and the preview shows the broken-image placeholder.

## Fix

Edit `src/index.css`:

1. Remove the `@import url('https://fonts.googleapis.com/...')` line from its current position (after `@tailwind utilities;`).
2. Place it as the very first line of the file, **before** the three `@tailwind base; @tailwind components; @tailwind utilities;` directives.

Result: Vite parses the CSS successfully, the dev server resumes serving styles, React mounts, and the preview renders normally again.

## Out of scope

- No changes to fonts, design tokens, or any component.
- No changes to edge functions, prompts, or templates.

## Verification

- Dev-server log no longer shows the `@import must precede all other statements` error.
- Preview iframe renders the app UI (not the broken-image placeholder).
