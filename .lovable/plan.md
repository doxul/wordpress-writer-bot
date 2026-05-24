## Goal

Stop auto-upgrading the recipe JSON call to an expensive model up front. Use the user's selected (cheap) model for everything, retry on the same model first, and only fall back to a stronger model as a last resort when sections are actually missing.

## New flow for the recipe JSON call

For each recipe post in `supabase/functions/generate-post/index.ts` (the recipe branch around line 2396–2467):

1. **Attempt 1** — call recipe JSON with the user-selected model (no upgrade, JSON mode on). This is also the only call running in parallel with intro / FAQ / image, so we don't slow the post down.
2. **Validate** the parsed JSON. A post is "incomplete" if any of these are missing/empty after parsing:
   - `ingredientGroups` empty or no items
   - `instructions` empty
   - `equipment` empty
   - `nutrition` missing core fields (calories + at least 4 of the 9 fields)
   - top-level parse failed entirely
3. **Attempts 2, 3, 4** — if incomplete, retry up to **3 more times with the same user-selected model**, each retry using the stricter prompt suffix already used today ("Return ONLY a single valid JSON object…"). Pick the best result across attempts (most complete sections wins; ties go to the latest).
4. **Attempt 5 (fallback)** — only if still incomplete after the 3 retries, call once with the upgraded stronger model (the existing `tinyModelRegex` → `mistral-large-latest` / `gpt-5-mini` / `gemini-2.5-flash` / `deepseek-chat` mapping). Merge: keep any sections the cheap model produced, fill the still-missing ones from the upgraded model's result.
5. **Final fallback** — if still incomplete, use the existing skeleton defaults (unchanged).

Remove the unconditional upfront upgrade at line 2400. `recipeJsonModel` is now only computed and used inside the attempt-5 branch.

## Edge cases / guardrails

- Stay within the 50s edge function limit: cap each retry to the same per-call timeout already used, and short-circuit retries as soon as the JSON is "complete" (no wasted calls when attempt 2 succeeds).
- Keep `tinyModelRegex` as the trigger for whether a fallback model exists. If the user's selected model isn't "tiny" (e.g. they picked `mistral-large-latest` themselves), skip attempt 5 entirely — retries on their model are enough.
- Log each attempt clearly: `Recipe JSON attempt N/4 with <model>: complete=<bool>, missing=[equipment,nutrition…]` so we can verify behaviour in edge function logs.
- Do not change the intro / FAQ / YouTube / image / HTML assembly paths. Recipe template HTML, prompts, fonts, theme colors, and the "tiny → upgrade" mapping itself remain locked.
- Token counting: each retry's token usage is already captured by `generateWithAI`'s accounting — no change needed.

## Files touched

- `supabase/functions/generate-post/index.ts` — only the recipe branch (lines ~2396–2467). No other templates, no client code, no DB.

## Verification

- Deploy `generate-post`.
- Bulk-generate ~5 recipes with a tiny model (e.g. `mistral-small-3b` / `gpt-5-nano`).
- In edge function logs, confirm:
  - Posts that succeed on attempt 1 show no retries and no upgrade call.
  - Posts that miss a section retry 2–4 times on the same tiny model.
  - Only posts still incomplete after attempt 4 call the upgraded model.
- Spot-check rendered posts: equipment, ingredients, instructions, nutrition all present.
