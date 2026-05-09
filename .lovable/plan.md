
## Why the live page still looks broken

I fetched `https://www.thejokefactory.org/bad-dad-jokes/` and confirmed:

- Container still has gray `background:#f8fafc` (old inline style)
- Score still uses `color:#111827` (not blue)
- No `.jf-vote br { display:none }` rule is present
- Reveal script still contains `if(reveal&#038;&#038;punch)` (old `&&` form, broken by WordPress)

But the local renderer in `generate-post/index.ts` and `republish-posts/index.ts` is already correct (blue score, transparent container, `br` hidden, nested-if reveal). So the problem is **not** the renderer — it's that this post's HTML in WordPress (and in our DB) was never re-rendered through the new code.

Two real root causes prevent the fix from propagating:

1. **`publish-post` does not re-render joke HTML.** It sends `post.content` straight to WordPress. So any normal publish path leaves stale joke HTML untouched.
2. **`republish-posts.extractJokesFromHtml` is brittle for already-migrated content.** It looks for setup inside a `<p>...</p>`, but the new format stores setup inside a `<div>...</div>`. Once a post is rendered with the new code, a future re-extract returns `null` and the content is left as-is. (Fine for `bad-dad-jokes` today, but breaks future fixes.)

## Plan

### 1. Make `publish-post` re-render joke HTML before sending to WordPress

In `supabase/functions/publish-post/index.ts`:

- Add the same `extractJokesFromHtml` + `renderJokesHtml` + `maybeRewriteJokeContent` helpers that exist in `republish-posts` (kept inline — no shared module since edge functions can't share files cleanly).
- Before building `wpPostData`, do `const renderedContent = maybeRewriteJokeContent(post.content)` and use that for `content`.
- If `renderedContent !== post.content`, also persist it back to `posts.content`.

This guarantees every publish or republish path produces the new design.

### 2. Make the joke extractor tolerant of both `<p>` and `<div>` setup

In both `generate-post` and `republish-posts` versions of `extractJokesFromHtml`:

- Replace the setup regex `<p[^>]*>...</p>` with one that matches the first `<p>` **or** `<div>` inside `.jf-body` (excluding the punchline `<div data-jf-punchline>` and the reveal-button wrapper). Use a marker-based approach: take the first text-bearing element before `data-jf-reveal`.
- Concretely: capture setup as the first `<(p|div)[^>]*>([\s\S]*?)</\1>` in `body`, ignoring any element that contains `data-jf-reveal` or `data-jf-punchline`.

This makes future re-renders idempotent and self-healing even after the format changes again.

### 3. Normalize the existing bad-dad-jokes post once

After deploy, the user clicks Republish on `bad-dad-jokes` (and any other already-published joke post). With fixes #1 and #2 in place, this will:

- Re-render the stored content with the new template
- Persist the new content to `posts.content`
- POST to `wp-json/wp/v2/posts/{id}` to update WordPress in place

If the user wants, we can also add a one-shot "Re-render all joke posts now" button later, but the per-post Republish flow is sufficient.

### 4. Verification

After deploy and a Republish click on `bad-dad-jokes`, fetch the live page and confirm:

- `<div class="jf-jokes-container" style="...background:transparent`
- `<span data-jf-score style="...color:#2D7FF9`
- `.jf-vote br{display:none !important;}` is present in the inline `<style>`
- Script contains `if(reveal){if(punch){` (no `&&`)
- Reveal Punchline button works in the live page

## Files to change

- `supabase/functions/publish-post/index.ts` — add joke re-render before sending to WordPress, persist back to DB
- `supabase/functions/republish-posts/index.ts` — broaden setup regex to match `<p>` or `<div>`
- `supabase/functions/generate-post/index.ts` — keep the extractor (used elsewhere) in sync with the same broadened regex

## Out of scope

- No DB migration. Content normalization happens lazily on the next publish/republish per post.
- No template / prompt changes. Joke template remains LOCKED.
