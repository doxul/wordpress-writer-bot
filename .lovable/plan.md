## Goal

Make your custom joke prompt actually persist and get used during generation. **Joke template only.** No other template (listicle, article, recipe, infolist) is touched, no generation logic, no rendering, no fonts, no card design, no AI/provider behavior.

## Root cause

- "Joke Article" is a hardcoded local seed with id `default-joke`. It's never in the database until you save it.
- On save it tries to insert a new DB row, but errors are only `console.error`'d — the toast still says "Template updated", so a silent failure looks like a successful save. On reload the seed reappears with the original prompt.
- Even if save succeeded, `bulk-generate/index.ts` (line 509) overrides any `template_id` starting with `default-` with hardcoded prompts, ignoring your saved version.

## Fix — joke-only

### 1. `src/stores/appStore.ts` — joke save path only
- In `updateTemplate`, **only when `id === 'default-joke'`**, change the upsert behavior:
  - Look up an existing row in `content_templates` where `type = 'joke'` AND `is_default = true` for the user.
  - If found → UPDATE that row with the new joke prompt / font / name.
  - If not found → INSERT a new row with `is_default = true` and `type = 'joke'`.
  - On error, surface a `toast.destructive` so silent failures stop happening.
- All other `default-*` templates keep their current behavior — untouched.

### 2. `src/hooks/useCloudSync.ts` — joke-only merge
- When loading templates from DB, if a row has `type = 'joke'` AND `is_default = true`, merge its values onto the local `default-joke` seed (so the UI keeps showing one "Joke Article" with your saved prompt).
- All other template loading logic — untouched.

### 3. `supabase/functions/bulk-generate/index.ts` — joke-only override lookup
- In the existing `default-*` branch, **only when `job.template_id === 'default-joke'`**, first query `content_templates` for `type = 'joke'` AND `is_default = true` for the job's user.
- If a row exists, use it. Otherwise fall back to the existing hardcoded `default-joke` seed (current behavior preserved).
- All other defaults (`default-listicle`, `default-article`, etc.) — untouched, same code path as today.

### 4. `mem://features/joke-template.md`
- Add one line: "User's custom `jokePrompt` is persisted as a `is_default = true` row of `type = 'joke'` and overrides the seed in the editor and in bulk generation."

## What does NOT change

- Joke continuation loop, dedup, stop conditions, AI provider routing.
- HTML / card / vote / font rendering.
- Any other template type (listicle, article, recipe, infolist) — code paths and behavior identical.
- Database schema — `is_default` already exists, just starts being used for the joke override.
- WordPress publishing, scheduling, bulk job recovery — all untouched.

## Files touched

- `src/stores/appStore.ts` — small joke-only branch in `updateTemplate` + error toast.
- `src/hooks/useCloudSync.ts` — small joke-only merge when loading.
- `supabase/functions/bulk-generate/index.ts` — small joke-only DB lookup before the existing fallback.
- `mem://features/joke-template.md` — one-line note.
