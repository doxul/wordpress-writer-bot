## What I found
- The code fix only affects newly generated recipes.
- These live posts still contain saved old HTML in the database and WordPress:
  - `lemon drop recipe`
  - `jerk chicken recipe`
- The saved content literally has `[object Object]` inside the notes HTML, so republishing as-is will keep sending the broken text.

## Plan
1. Add a repair step to `supabase/functions/republish-posts/index.ts` before it sends content to WordPress.
2. Detect recipe notes blocks containing `[object Object]`.
3. Replace only that broken Notes block with a safe fallback note like:
   - `For best results, read through the recipe before starting and adjust seasoning, cook time, or chilling time as needed.`
4. Persist the cleaned content back to the `posts` table during republish, so future republishes stay clean.
5. Deploy the updated `republish-posts` function.
6. Republish the affected posts so WordPress receives the repaired HTML:
   - lemon drop recipe
   - jerk chicken recipe

## Technical details
- This will not modify the locked recipe template or prompts.
- This is a targeted cleanup for already-saved broken content.
- New recipes are already protected by the `normalizeNotes()` fix in `generate-post`.