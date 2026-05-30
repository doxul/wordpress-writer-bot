# Fix "Failed to save post: undefined" in bulk-generate

## What's actually happening

I traced the error to `supabase/functions/bulk-generate/index.ts:709`:

```ts
throw new Error(`Failed to save post: ${saveError.message}`);
```

When the Supabase JS insert returns an error whose `.message` is missing, the template literal renders the string `"undefined"` — that's literally what you see in the UI, **not** the real failure reason.

I checked job `f84c2c86…` and the database:

- The job recorded `"best place to sell domains"` and `"best web hosting in nigeria"` as failed with that exact message.
- But both posts **exist in `posts`**, were published to WordPress (`wordpress_post_id = 694` and `687`), and have full content.

So the row was actually inserted and the WP publish even succeeded later — what failed was just the **client-side response parsing** of the `.insert().select().single()` call (most likely a transient fetch hiccup mid-request inside the long-running 50s edge function). The error object came back with `code/details/hint` but no `.message`, so our log + the `failed_posts` entry became useless noise.

## Fix

Three small, surgical changes inside `saveAndPublishPost` in `supabase/functions/bulk-generate/index.ts` — no template/prompt changes, no schema changes, no behavior change for genuinely failing inserts.

### 1. Log the full error shape

Replace the bare `saveError.message` interpolation with a serializer that includes `code`, `details`, `hint`, and `message`, so future occurrences are diagnosable from the failed_posts entry.

### 2. Phantom-error recovery

When `saveError` is present but `saveError.message` is falsy (the exact symptom we saw), do a follow-up read:

```ts
select id, title, content, excerpt
from posts
where user_id = job.user_id
  and title = generateResult.title
  and created_at > now() - interval '2 minutes'
order by created_at desc
limit 1
```

If a row is found, treat the insert as successful and continue with the publish/scheduling branch using that row as `savedPost`. This is what should have happened for the two affected topics — they would have been recorded as completed instead of failed.

### 3. One retry for true phantom misses

If the follow-up read returns nothing, retry the insert once after a 500ms delay before giving up. Only after that retry also fails do we add the topic to `failed_posts`, and the error message now contains the structured error (code/details/hint), not the string `"undefined"`.

## What this does NOT change

- No edits to any generator prompts, templates, or the locked listicle / recipe / infolist / joke / fashion-news flows.
- No change to the duplicate-check, hot-link featured image, or WordPress publish logic.
- No DB migration.
- Existing rows in `failed_posts` are left as-is; the fix prevents the noise going forward.

## Verification after build

1. Run a small bulk job (3–5 topics) and confirm normal success path still works and tokens still accumulate.
2. Inspect `failed_posts` on the next big job — entries (if any) should now carry a real `code` / `details` string instead of `undefined`.
3. Spot-check that the two-minute lookup correctly recovers a phantom failure by temporarily simulating a `{ error: {}, data: null }` response in a dev branch (optional).
