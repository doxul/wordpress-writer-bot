# Fix "[object Object]" in Recipe Notes Section

## Problem
On posts like https://www.shebasrecipes.com/shredded-chicken-recipe/, the Notes section renders literally as `[object Object]`.

Root cause: the recipe JSON returned by the AI sometimes contains `notes` as an array of strings, an array of `{text: "..."}` objects, or a single object — not always a plain string. The current code in `supabase/functions/generate-post/index.ts` (line 2985) interpolates `${recipeData.notes}` directly, which calls `.toString()` on objects and produces `[object Object]`.

## Fix (single file: `supabase/functions/generate-post/index.ts`)

Add a small `normalizeNotes()` helper used right before rendering the notes block (around line 2984). It handles:

- **string** → use as-is
- **array of strings** → join into `<ul><li>…</li></ul>`
- **array of objects** (e.g. `{text}`, `{note}`, `{title, text}`) → extract text, render as list
- **single object** → extract its text field, or `JSON.stringify` fallback
- **empty / falsy** → skip the section (existing `if (recipeData.notes)` guard, but also skip if normalized result is empty)

Then render `${normalizedNotes}` instead of `${recipeData.notes}`.

No prompt changes (template is locked). No DB / edge-function-config changes. Republish or regenerate the affected posts afterwards to update WordPress.

## Verification
- Regenerate one affected recipe (e.g. shredded chicken) and confirm the Notes section shows real text, not `[object Object]`.
- Spot-check a recipe whose AI response returns notes as a plain string — still renders normally.
- No regression in other sections (ingredients, instructions, nutrition).

## Out of scope
- Other templates (listicle, article, joke, etc.) — only the recipe notes path is broken.
- Retroactively fixing already-published posts on WordPress (user can re-run republish-posts for them after the fix is deployed).
