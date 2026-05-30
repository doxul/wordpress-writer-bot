# Local WP slug cache for fast duplicate checking

## Goal

For every WordPress site in the app, mirror its post slugs into a local Lovable Cloud table. The bulk generator checks this local cache first — if the slugified topic matches an existing slug for the target site, the topic is skipped instantly with no WP REST call. A WP fetch only happens as a fallback to catch posts published after the last sync. The cache is also kept fresh by inserting every newly-published slug.

## Rollout strategy

**Phase 1 — cinenetworth.com only.** Build the cache, sync function, and bulk-generate cache lookup, but expose the "Sync slugs" button only for `cinenetworth.com` (or hardcode the first sync to that site). Use this as the proving ground for the ~86 k slug import. Validate end-to-end before touching any other site.

**Phase 2 — all sites.** Once Phase 1 is verified, expose a "Sync slugs from WordPress" option in WordPress Settings for every site row, so any site can be imported on demand with the same flow.

## What I'll build

### 1. New table `wp_slug_cache`

| column | type | purpose |
|---|---|---|
| `id` | uuid PK | row id |
| `site_id` | uuid | reference to `wordpress_sites.id` |
| `slug` | text | WP post slug, lowercase, no leading/trailing dash |
| `wp_post_id` | integer | WP post id (handy for debugging; nullable) |
| `status` | text | WP status (`publish` / `future` / `draft` / `pending` / `private`) |
| `synced_at` | timestamptz | last time this row was touched |

- Unique constraint on `(site_id, slug)` so re-syncs are idempotent.
- Index on `(site_id, slug)` for instant lookup.
- RLS + GRANTs identical to other tables (authenticated full CRUD, service_role all).
- No FK to `wordpress_sites` (project convention — none of the other tables use FKs).

### 2. New table `wp_slug_sync_jobs`

Mirrors the shape of `cleanup_jobs` — tracks long-running syncs so a 50 s edge function can self-continue.

Columns: `id`, `user_id`, `site_id`, `status` (`pending` / `running` / `completed` / `failed`), `current_page` (int), `per_page` (int default 100), `total_synced` (int), `total_estimated` (int, from WP `X-WP-Total` header), `error` (text), `created_at`, `updated_at`.

### 3. New edge function `sync-wp-slugs`

- POST `{ jobId }` — creates a job if not given, then runs.
- Walks `GET {wpUrl}/wp-json/wp/v2/posts?status=publish,future,draft,pending,private&_fields=id,slug,status&per_page=100&page=N` in parallel batches of 5 pages, authenticated with the site's app password.
- Upserts each `{site_id, slug, wp_post_id, status, synced_at=now()}` via `.upsert({...}, { onConflict: 'site_id,slug' })`.
- Persists `current_page` after each batch and self-invokes (fire-and-forget POST) when nearing the 50 s budget — same pattern as `bulk-generate`.
- When WP returns an empty page, sets `status='completed'`, writes `total_synced`.

### 4. "Sync slugs" button

- **Phase 1:** Show the button only on the `cinenetworth.com` row in `WordPressSettings.tsx`.
- **Phase 2:** Show it on every site row.
- Both phases share the same UI: small button next to the site, with live progress polled from `wp_slug_sync_jobs` (`synced / estimated`) every few seconds while running.

### 5. Use the cache in `bulk-generate`

Inside the existing duplicate scan loop (around line 1289):

```ts
// 1. Slugify the topic the same way WP does (existing dupHelpers.slugify).
// 2. Batch-query Lovable Cloud:
//    select slug, status from wp_slug_cache
//    where site_id = job.site_id and slug in (...batch slugs)
// 3. Mark any matched topic as duplicate immediately — no WP REST call.
// 4. Only topics NOT in the cache fall through to the existing WP /posts?slug= lookup,
//    so brand-new posts published since the last sync are still caught.
```

This is purely additive — current WP fallback, retries, and skip logic are untouched. Works for every site that has rows in `wp_slug_cache`; sites without a cache simply fall through to the existing WP check.

### 6. Keep the cache fresh on new publishes

In `bulk-generate` `saveAndPublishPost`, right after a successful WordPress publish (after we have `wpPostId` and the WP response confirms the slug), insert `{site_id, slug: expectedSlug, wp_post_id, status, synced_at}` into `wp_slug_cache` (upsert on conflict, ignore errors). The cache stays current as the app publishes — no full re-sync needed between bulk jobs.

## What I am NOT changing

- No template / prompt / image / hot-link logic touched.
- WP fallback duplicate check remains intact — the cache is a fast pre-filter, not a replacement.
- No changes to the `posts` table or any other existing table.
- `skip_duplicate_check=true` still bypasses everything (cache and WP) exactly like today.

## Verification

**Phase 1 (cinenetworth.com):**
1. Migration applies cleanly; tables and grants present.
2. Click "Sync slugs" on cinenetworth.com → job runs to `completed`, ~86 k rows land in `wp_slug_cache`.
3. Run a 20-topic bulk job with 5 known existing slugs → all 5 marked skipped from cache (logs show `Local cache hit: slug="..."`), no WP REST calls fired for those 5.
4. Publish a new post via the app → confirm a row appears in `wp_slug_cache` automatically.

**Phase 2 (all sites):**
5. "Sync slugs" button appears on every site row and works identically.
