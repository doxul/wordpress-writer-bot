## What is causing it

Your custom joke prompt is not saved in the backend right now. I checked `content_templates` for `type='joke'` and there are **0 saved joke template rows**, so the app has no custom prompt to load. Because of that, the UI and bulk generator fall back to the built-in `default-joke` prompt.

There is also a code bug: the template save flow can fail silently. `updateTemplate()` returns nothing on failure, but `Templates.tsx` still shows **"Template updated"**, so it can look saved even when the backend write did not happen.

## Fix plan

1. **Make joke template saves reliable**
   - Update `src/stores/appStore.ts` so `updateTemplate()` returns `true` only after the backend write succeeds.
   - Return `false` for missing auth, lookup failure, insert/update failure, or missing template state.
   - Keep the special `default-joke` behavior, but make it create/update a single saved joke override row with `type='joke'` and `is_default=true`.

2. **Stop fake success messages**
   - Update `src/components/templates/Templates.tsx` so it only shows **"Template updated"** when `updateTemplate()` returns success.
   - If save fails, show a red error toast and keep the editor open so your prompt is not lost.

3. **Confirm the saved prompt actually persisted**
   - After saving the `default-joke` prompt, read it back from the backend.
   - If the saved `joke_prompt` does not match what you entered, show a failure toast instead of closing the editor.

4. **Make bulk generation prefer the saved prompt**
   - Keep the existing bulk logic that checks for the saved `is_default=true` joke row before using the hardcoded fallback.
   - No prompt/layout/generation changes are needed; once the save bug is fixed, bulk jobs using `default-joke` will receive your custom `joke_prompt`.

## What will not be changed

- I will not change your joke prompt text.
- I will not change the joke template layout.
- I will not change the joke generation pipeline.
- I will not modify existing published posts.

## Verification after implementation

- Save a changed joke prompt.
- Refresh the app and reopen the joke template; the custom prompt should still show.
- Backend should contain one saved joke template override row.
- A new joke bulk job should pass that saved `joke_prompt` into `generate-post` instead of the built-in default.