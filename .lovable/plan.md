## Plan

Fix the listicle cleanup so future posts never publish visible markdown asterisks anywhere in the content, including intro paragraphs, product titles, product descriptions, excerpts, and republish paths.

### 1. Add one final content sanitizer in `generate-post`
- Create a shared helper in `supabase/functions/generate-post/index.ts` that removes markdown emphasis markers globally:
  - `**text**` → `text`
  - `*text*` → `text`
  - leftover standalone `*` characters → removed
- Keep the cleanup focused on asterisks only, since the user said asterisks are not needed anywhere.

### 2. Apply it at final listicle assembly
- Sanitize `introContent` before it is inserted into the listicle HTML.
- Sanitize every `productDescription` paragraph before it is rendered.
- Keep the existing product title guard, but route title output through the same final cleanup as a backstop.
- Build `excerpt` from the sanitized intro so saved excerpts do not contain `**` either.

### 3. Add publish-time protection
- In `supabase/functions/bulk-generate/index.ts`, sanitize `generateResult.content` and `generateResult.excerpt` before saving to the database.
- Sanitize `savedPost.content` / `savedPost.excerpt` before auto-publishing to WordPress.
- Sanitize the retry/republish content path in the same file so posts retried from publish errors are cleaned too.

### 4. Add manual republish protection
- In `supabase/functions/publish-post/index.ts`, sanitize `post.content` and `post.excerpt` before sending to WordPress.
- In `supabase/functions/republish-posts/index.ts`, sanitize rendered content and excerpt before updating WordPress.

### Result
Future listicle posts and any future publish/republish action will strip visible `*` / `**` from the entire HTML content, not just product titles. Existing already-published WordPress pages will need to be republished through the app to be cleaned on the live site.