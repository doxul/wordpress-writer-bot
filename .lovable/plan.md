## Why the duplicate happened

`https://www.cinenetworth.com/chuck-d-net-worth-2/` exists because:

1. The original `chuck-d-net-worth` post (WP id **30377**) was already published on **2025-07-20** by an earlier run.
2. In yesterday's bulk run (job `8e49df76`), the duplicate-scan step at `bulk-generate/index.ts` line 1003 calls:
   ```
   GET /wp-json/wp/v2/posts?search=chuck d net worth&per_page=100&status=publish
   ```
   WordPress returns the 100 posts it considers most relevant, ordered by its internal score — and `chuck-d-net-worth` (a 9-month-old post) is **not** in the first 100. Verified just now: the response contains `chuck-d-net-worth-2`, `chuck-sanders-net-worth`, `chuck-lucius-net-worth`, … but NOT the original `chuck-d-net-worth`.
3. Because the dup check missed it, the topic was generated and POSTed to WordPress. WordPress saw the slug collision with the existing `chuck-d-net-worth`, auto-appended `-2`, and returned id `118419` — which is what's stored in `completed_posts`.

So this is not a re-publish-of-the-same-run bug (the previous fix for that is working — I verified `completed_posts` has zero duplicate topic names across all 2640 entries). It's a **dup-scan false negative** caused by WP's `?search=` ranking + the `per_page=100` hard cap.

There is also a secondary concern with the same `_v2` suffix pattern in the publish retry path (lines 736–769): if WordPress receives the POST, creates the post, but the response is dropped/timed out, the retry would also create a `-2` post. That has not been confirmed for chuck-d (only one of the two posts is from this run) but it's the same failure mode and worth hardening at the same time.

## Plan

Single file: `supabase/functions/bulk-generate/index.ts`

### 1. Replace the `?search=` dup check with a slug-exact lookup
The WP REST API supports `?slug=<exact-slug>` which returns the single matching post regardless of age, with no 100-result ranking issue.

Change lines 1000–1028 (`dupCheckResults = await Promise.all(...)`) so each topic does:
```
GET /wp-json/wp/v2/posts?slug={slugify(topic.name)}&status=publish,future,draft,pending,private&_fields=id,slug,status
```
(use the authenticated request that's already there so non-public statuses are visible). If the array is non-empty → duplicate.

This is also strictly faster (1 result instead of 100) and removes the relevance-sort dependency.

Keep the existing `Promise.all` parallelism and the per-topic try/catch so a single failure doesn't block the batch.

### 2. Pre-publish slug-exact safety check (defense in depth)
Just before the WordPress POST in `saveAndPublishPost` (around line 749), do one more `?slug=` lookup. If a post with that slug already exists, do NOT POST — instead return:
```
{ topic: ..., postId: savedPost.id, published: false, skipped: true,
  reason: 'WordPress slug already exists', existingWordpressPostId: <id> }
```
This catches both:
- A post that was created mid-run by another instance/race
- A post created by a previous run that the dup-scan missed (e.g. for skip_duplicate_check jobs we still avoid the `-2` suffix problem)

### 3. Make the WordPress publish retry idempotent
After a failed POST attempt (network error or non-2xx), before retrying, do `?slug=<slug>&status=publish,future,draft` to see if the prior attempt actually created the post on the server. If it did, treat the original attempt as success, fetch the id from that response, skip the retry. This eliminates the "WP saved it but the response didn't reach us → retry creates -2" failure mode.

### 4. One-time cleanup script (separate, optional)
Add a small admin-only edge function `cleanup-wp-slug-duplicates` that, given a `siteId`:
- Lists all posts ending in `-2`, `-3`, …
- For each, checks whether the un-suffixed slug also exists
- Reports them (does NOT auto-delete) so the user can review and delete the wrong one in WP admin.

This is separate work — only build it if the user wants the historical `-2` posts cleaned up. Leave out by default.

### 5. Logging
- Log the exact slug being checked and the boolean result for each dup check.
- Log "Pre-publish dup guard tripped" when step 2 fires.
- Log "WP retry: prior attempt actually succeeded (id=…), skipping retry" when step 3 fires.

### 6. Validation
- Run a small test job that includes a topic whose slug already exists on the target site but is NOT in the top-100 `?search=` results. Confirm it is now flagged as duplicate and skipped (no new `-2` post created).
- Confirm logs show `slugLookup → found: true` for the test topic.

### Out of scope
- No DB schema changes.
- No UI changes.
- No changes to `generate-post`, `publish-post`, or any template.
- Historical `-2` posts already on WordPress are NOT auto-deleted.
