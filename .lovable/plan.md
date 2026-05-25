## What's happening

The murgh curry post (and ~30 others) has a Notes block that literally contains JSON text:

```
{"tips":["For extra flavor...","Use chicken thighs..."],"substitutions":["Substitute yogurt..."]}
```

The earlier `normalizeNotes()` helper only handled string / array / generic object shapes, and the `repairRecipeNotes()` cleaner in republish only looked for the literal string `[object Object]`. The new failure mode is different: the saved HTML contains a stringified JSON object with keys like `tips` and `substitutions`.

## Plan

1. **`supabase/functions/generate-post/index.ts` — extend `normalizeNotes()`**
   - When `recipeData.notes` is an object, detect keyed-array shapes (`tips`, `substitutions`, `variations`, `storage`, `serving`, `notes`, etc.).
   - For each key with a string or array value, render a labeled section:
     - `<p><strong>Tips</strong></p><ul><li>…</li></ul>`
     - `<p><strong>Substitutions</strong></p><ul><li>…</li></ul>`
   - Reuse the existing per-item `extract()` helper so each list item is a clean string.
   - Keep the existing string and array branches unchanged.

2. **`supabase/functions/republish-posts/index.ts` — extend `repairRecipeNotes()`**
   - Inside the `wprm-recipe-notes` div, if the inner content starts with `{` and parses as JSON, convert it to the same labeled `<strong>…</strong><ul>` HTML as the generator (shared small formatter at top of file).
   - If parsing fails, fall back to the existing safe fallback sentence.
   - Keep the `[object Object]` cleanup branch.
   - Persist the cleaned HTML back to `posts.content` (already done by the existing republish flow).

3. **Repair the 30 affected posts**
   - Query: posts whose `content` matches `wprm-recipe-notes...">\s*\{`.
   - Republish them via the updated `republish-posts` function so WordPress and the database both get the fixed HTML.

## Technical details

- No changes to the locked recipe template, prompts, colors, or layout — only the Notes inner HTML is touched.
- Shared formatter signature: `formatNotesObject(obj) → string` used by both functions to guarantee identical output.
- Section key → label map (case-insensitive): tips → Tips, substitutions → Substitutions, variations → Variations, storage → Storage, serving → Serving, make_ahead/makeAhead → Make Ahead, notes → Notes. Unknown keys are title-cased.
- Repair loop runs in small batches against the `republish-posts` function with the existing site id, so it follows the normal publish path and updates `posts.content` + WordPress in one pass.
- New recipes generated after deploy will already render correctly because of step 1.
