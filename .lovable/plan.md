## Why duplicates are still appearing

The apostrophe slug fix is **deployed and correct** — verified live: WP's slug for `best curling iron that won't damage hair` is `best-curling-iron-that-wont-damage-hair`, which is exactly what our `slugify` now produces.

The remaining duplicates are caused by a **different bug in the same duplicate-scan call**:

```
GET /wp-json/wp/v2/posts?slug=...&status=publish,future,draft,pending,private&per_page=5
```

Live test against `indiefashiondaily.com` returns HTTP 400:
```
{"code":"rest_invalid_param","message":"Invalid parameter(s): status",
 "data":{"status":400,"params":{"status":"Status is forbidden."}}}
```

The `status=private` (and often `pending`) values require the WP user to hold `read_private_posts`. The site's app-password user does not have that capability, so the **whole request fails**. In `bulk-generate/index.ts` at line 1245, `wpResponse.ok === false` logs a warning and returns `isDuplicate: false` — meaning every topic in that scan window is treated as new. The same flaw exists in the pre-publish guard around line 799 and again in the post-publish re-check at line 851.

So: apostrophe titles slip through because the query 400s, not because slugs mismatch.

## Fix (one file, three call sites)

Edit `supabase/functions/bulk-generate/index.ts`:

1. **Replace the rigid status list with a tiered query** in all three places that hit `?slug=...&status=...`:
   - Lines ~1230 (pre-generation scan), ~799 (pre-publish guard), ~851 (post-publish re-check).
   - Strategy: first try `?slug=...` with **no status param** (default returns `publish`). If that returns 0 hits, retry with `?slug=...&status=publish,future,draft`. If that also returns a 400, fall back to `?status=publish` alone. This way we always get at least the public/published lookup — which is what catches 100% of the apostrophe-title duplicates we're seeing now (every WP duplicate found via live curl is `status=publish`).
   - Wrap each call in a tiny helper `lookupBySlug(slug)` returning the first match or `null`, so the three call sites stay simple.

2. **Treat any non-OK WP response as "skip publishing, not safe"** instead of "not a duplicate":
   - When all tiers fail (network error, 5xx, 401), record the topic as `failed` with reason `"WP duplicate check failed — skipped to prevent duplicate"` rather than silently publishing. Safer default.

3. **Add a fast-path local check against our own `posts` table** before the WP call:
   - Query `posts` for matching `title` (case-insensitive) under the same `site_id`. If found and `wordpress_post_id IS NOT NULL`, mark as duplicate immediately — no WP round-trip needed. This makes the same-job and cross-job duplicate detection independent of WP REST quirks.

4. **Same `check-wordpress-posts/index.ts` update** — apply the tiered lookup there too so the standalone UI checker behaves consistently.

## What this fixes vs. doesn't

- **Fixes**: apostrophe-title duplicates (already-tested case), and any duplicate where the WP user lacks `private`/`pending` read permission. Restores the original duplicate-prevention behavior intended by the earlier fix.
- **Doesn't touch**: templates, prompts, generation pipeline, Mistral cost path, or the listicle layout.
- **Out of scope (flag for a separate follow-up)**: the `wordpress_post_id` reuse anomaly I spotted — `984`, `1408`, `1748`, `1776` are stored against many unrelated posts in our DB. Worth investigating in `publish-post/index.ts`, but it's a different bug and won't affect this duplicate fix.

## Files to edit

- `supabase/functions/bulk-generate/index.ts` — add `lookupBySlug` helper + local-DB pre-check; update 3 call sites (~30 lines).
- `supabase/functions/check-wordpress-posts/index.ts` — same `lookupBySlug` tier (~10 lines).

No DB migrations, no template/prompt edits, no UI changes.
