## Fix double-counted skip records in bulk jobs

### Problem recap
On long bulk jobs that pause/resume, `bulk-generate` re-walks topics from a lower index and re-runs the WordPress duplicate check. For topics it had already published in an earlier pass, it now finds the post on WP and appends a second `{ skipped: true }` entry. Result: history shows inflated skip counts (job `b5d84e26…` shows 735 pub + 858 skip on a 990-topic job, when reality is 735 pub + 255 actual skips).

### Fix 1 — `bulk-generate/index.ts`: don't re-process already-completed topics on resume

In the topic-iteration loop, before the WP duplicate check + generation runs for a topic, check whether that topic already exists in `job.completed_posts` with a successful outcome (`published`, `scheduled`, `skipped`, or even a drafted entry). If so, skip the topic entirely — no WP call, no new completed-post record, just advance `current_index`.

- Build a `Set<string>` of already-handled topic names from `completed_posts` once at job start (and refresh after each batch update).
- In the per-topic body, `if (handledTopics.has(topicName)) { advance index; continue; }` — placed BEFORE the duplicate-check fetch.
- This also dramatically cuts WP API load on resumes.

### Fix 2 — `BulkJobHistory.tsx`: dedupe metrics by topic

Update `parseJobMetrics` so badges reflect reality, not raw array length:
- Group `completed_posts` by `topic` (fall back to `postId` or array index if topic missing — legacy entries).
- For each topic, choose ONE canonical outcome with this priority:
  1. `published` or `scheduled` → counts as `published`
  2. has `error` and not skipped → `publishErrors`
  3. `skipped` → `skipped`
  4. otherwise → `drafted`
- Sum these per-topic outcomes for the badge counts.
- `failed` count stays as `failed_posts.length` (already topic-deduped).

Result for the example job: `735 pub · 0 draft · 255 skip · 0 pub-err · 0 fail` (totals to 990 ✅).

### Fix 3 — One-time data cleanup for existing jobs

For existing jobs with duplicate completion records, run a SQL UPDATE that rewrites each job's `completed_posts` to keep only one entry per topic (using the same priority rules as Fix 2). This makes historical jobs display correctly even before they're touched again.

- Done via a single SQL migration-style update using `jsonb_agg` + `DISTINCT ON (topic)` ordered by outcome priority.
- Affects only `bulk_generation_jobs` rows where `jsonb_array_length(completed_posts) > total_count`.

### Files touched
- `supabase/functions/bulk-generate/index.ts` — add handled-topics short-circuit at top of per-topic loop
- `src/components/history/BulkJobHistory.tsx` — rewrite `parseJobMetrics` to dedupe by topic
- One DB data update (via insert tool) to clean existing job records

### Out of scope
No template/prompt changes. No schema changes. No changes to retry/pacing logic from the previous round.
