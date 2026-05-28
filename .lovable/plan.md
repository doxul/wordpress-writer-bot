## Problem

Preview shows the grey broken-image placeholder again. Dev-server log still reports the old Vite error:

```
@import must precede all other statements
5 | @import url('https://fonts.googleapis.com/...')
```

But `src/index.css` already has the `@import` correctly on line 1 (fixed in the previous turn). The Vite dev server is stuck on the stale failed CSS module and isn't recovering via HMR, so the preview keeps serving the broken state.

## Fix

Restart the Vite dev server so it re-parses `src/index.css` from scratch. No code changes needed — the file is already correct.

## Verification

- Dev-server log shows a clean `VITE ready` with no `@import must precede` error.
- Preview iframe renders the app UI normally.

## Out of scope

- No edits to CSS, components, edge functions, or templates.
