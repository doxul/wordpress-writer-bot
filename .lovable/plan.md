# Speed up the History tab

## Why it's slow

`BulkJobHistory.tsx` does:

```ts
supabase.from('bulk_generation_jobs').select('*').order('created_at', { ascending: false })
```

Two problems compound:

1. **`select('*')` with no limit** pulls every row of `bulk_generation_jobs`, including three large JSONB columns: `completed_posts`, `failed_posts`, `topics`. Long bulk jobs (hundreds of topics, each with post payloads/errors) can make a single row dozens of KB to multi-MB. With many historical jobs this becomes a multi-MB JSON response that has to be downloaded, parsed, and rendered on every tab open.
2. **Backend is currently flaky** — the network log shows `Failed to fetch` on this exact request, and direct DB queries from this session are timing out (`Connection terminated due to connection timeout`). A heavy `select *` against a stressed instance is the worst case; it amplifies timeouts and forces full retries.

Also minor: the component refetches on every mount with no caching, and computes `parseJobMetrics` over the full `completed_posts` JSON for every row on the client.

## Plan

### 1. Slim the list query (biggest win)

In `BulkJobHistory.tsx` `fetchJobs`, stop selecting the heavy JSONB blobs and add a limit:

- Replace `select('*')` with an explicit column list that excludes `completed_posts`, `failed_posts`, `topics` payloads.
- Compute metrics server-side via SQL-derived counts so the list view doesn't need the arrays at all. Add lightweight computed columns to the select using a Postgres view or a generated/derived count strategy:
  - Add a database view `bulk_generation_jobs_summary` with: all scalar columns + `published_count`, `drafted_count`, `skipped_count`, `publish_error_count`, `failed_count`, `failed_topics` (text[] only when needed for the "Retry Failed" button), `publish_error_post_ids` (text[] only when needed for "Retry Publish").
  - Frontend selects from the view instead of the base table.
- Add `.limit(50)` (most recent jobs) with a "Load more" button for older ones.

### 2. Fetch full job payload lazily

`handleRetryPublish` / `handleRetryFailed` / `handleRestart` are the only places that need the full job rows. Change them to fetch the single job's `completed_posts` / `failed_posts` / `topics` on-demand by id, instead of relying on already-loaded arrays.

### 3. Cache + don't block paint

- Wrap `fetchJobs` in React Query (`useQuery(['bulk-jobs'], …, { staleTime: 30_000 })`) so re-opening the tab is instant from cache and only refetches in the background.
- Render the table shell immediately; show a row-level skeleton while loading instead of the full-page spinner.

### 4. Index sanity check

Confirm an index exists on `bulk_generation_jobs(created_at desc)` (and ideally `(user_id, created_at desc)` once we scope by user). Add via migration if missing.

## Technical notes

- View must be created with `WITH (security_invoker=on)` so existing RLS on `bulk_generation_jobs` still applies.
- The current "dedupe by topic" logic in `parseJobMetrics` needs to be mirrored in the SQL (use `jsonb_array_elements` + `DISTINCT ON (topic)` with the same priority order: published > publishErrors > skipped > drafted). Keep one canonical implementation; the client just reads the numbers.
- Backend instability (Cloud responding with timeouts right now) is a separate signal — if it persists after this change, recommend the user upgrade the Lovable Cloud instance size in Backend → Advanced settings.

## Expected impact

- Payload per History open: ~MBs → ~tens of KB.
- Time to first paint: spinner → table in <300 ms on a healthy backend, instead of multi-second.
- Re-opening the tab: instant (cached).
- Eliminates the `Failed to fetch` failures caused by oversized requests timing out under Cloud load.
