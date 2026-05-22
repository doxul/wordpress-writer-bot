# Fix zero-product listicles (and recover the broken one)

The post `mygiftsandsouvenirs.com/workout-gifts-for-mom` shipped with "Top **0** workout gifts" because Amazon PA-API returned 0 products for that slot during the bulk run (almost certainly throttled — PA-API allows ~1 req/sec and the batch was firing 5 topics in parallel × 4 query variants). The pipeline logged `SHORT-LISTICLE` but still published the empty article.

Three changes, all scoped to listicles + a one-shot repair tool. No template/prompt edits.

---

## 1. Amazon throttle backoff — `supabase/functions/generate-post/index.ts`

In `searchAmazon` (around line 189–223), wrap the `fetch` in a retry loop:

- Up to **3 attempts** per call.
- Retry only on `429`, `503`, or response bodies containing `TooManyRequests` / `RequestThrottled` / `Throttl`.
- Exponential backoff with jitter: `1200ms * attempt + random(0–400ms)`.
- All other errors return `[]` immediately (unchanged behavior).

This adds at most ~3.5s to a genuinely throttled call, and 0ms to a successful one.

## 2. Hard product-count guarantee — same file

In the listicle path (around line 5762, right after `LISTICLE-SAFETY-V2 summary` log), add:

```ts
const minRequired = Math.max(3, Math.ceil(itemCount / 3));
if (keptResults.length < minRequired) {
  throw new Error(
    `LISTICLE-EMPTY: only ${keptResults.length}/${itemCount} valid products found ` +
    `(min ${minRequired}). Amazon pool=${uniqueCandidates.length}, valid=${validCandidates.length}. ` +
    `Likely PA-API throttling — bulk-generate will retry.`
  );
}
```

Effect: a listicle with fewer than `ceil(itemCount/3)` products fails the post. `bulk-generate` already retries failures up to `MAX_RETRIES = 2` (and uses `RATE_LIMIT_MAX_RETRIES = 5` when the error message looks rate-limited), so the topic gets re-attempted with a fresh Amazon call instead of publishing a stub.

Default for the Listicle Template (`itemCount=10`) → minimum 4 products. For `itemCount=5` → minimum 3.

## 3. Repair function — new `supabase/functions/repair-empty-listicles/index.ts`

Small one-shot endpoint we can call from the dashboard or via curl. Flow:

1. Query `posts` where `status = 'published'` AND `content LIKE '%Top 0 %'` (also catches `Top 0`).
2. For each broken post:
   - Re-invoke `generate-post` with the same topic (post.title), templateId, site, and AI provider/model.
   - If new content also fails (`LISTICLE-EMPTY` thrown) → leave the post alone, log skip.
   - On success: `PUT` to `${site_url}/wp-json/wp/v2/posts/${wordpress_post_id}` with the new title/content/excerpt using the site's Basic Auth credentials.
   - Update the `posts` row with new content + `updated_at`.
3. Returns `{ checked, repaired, skipped, errors }`.

Manual trigger only (no schedule). After deploy, we run it once and the workout-gifts-for-mom post gets rewritten in place — same URL, same WP post ID.

---

## Files changed

- `supabase/functions/generate-post/index.ts` — `searchAmazon` retry loop + listicle min guard.
- `supabase/functions/repair-empty-listicles/index.ts` — new file.

## Files NOT changed

- Listicle template HTML/prompts (locked per project memory).
- `bulk-generate` (existing retry logic already handles thrown errors correctly).
- `publish-post` (unaffected — repair uses WP PUT directly).

## Verification

1. Trigger a 10-topic listicle bulk run → confirm logs show no `Amazon API error` on first attempt for healthy topics; any throttled topic shows `Amazon throttled… Backing off` then succeeds.
2. Force-empty case: temporarily run a nonsense topic ("zzzqqq xyz gifts") → confirm generate-post throws `LISTICLE-EMPTY` and bulk-generate retries instead of publishing.
3. Call `repair-empty-listicles` → confirm the workout-gifts-for-mom post on WP is rewritten with 10 real products and the URL is unchanged.
