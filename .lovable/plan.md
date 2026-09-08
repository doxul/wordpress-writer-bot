# Speed up the CineNetWorth name audit

## Where it stands

The scan has checked 882 of 86,302 names in about 73 minutes — roughly 12 names a minute, which means several days to finish. Nothing is broken; it is simply doing one small batch at a time, one name at a time inside that batch.

Three things cost the time:

1. Only one scan worker runs. Each run checks 40 names, then hands over to the next run, so there is always dead time between batches.
2. Every name gets its own separate encyclopedia lookup, six at a time.
3. Names the encyclopedia can't confirm go to paid search, only two at a time — the slowest step, and most names end up there.

## Plan

1. **Look up names in bulk instead of one by one.** The encyclopedia can answer up to 50 names in a single request, so a batch of 40 becomes one or two requests instead of 40. This alone removes most of the waiting and costs nothing.
2. **Run many scan workers side by side (8 to start).** Each worker grabs its own block of names that no other worker can take, so they never duplicate work or overwrite each other's progress. Workers that die are simply replaced by the next one; a name is only marked finished once it is really checked.
3. **Widen the paid-search step** from 2 to 6 at a time, with automatic step-down if the search service starts rate-limiting. Total credits used stay the same — the same names are searched, just not one after another.
4. **Stop paying for names that don't need it.** Skip paid search for names already flagged as duplicates or misspellings, for non-person topics, and remember every name's result so a repeated name is free.
5. **Keep the live panel accurate** with the new parallel workers: names done, names left, percentage, estimated time left, paid searches used, plus how many workers are currently active.

Expected effect: from about 12 names a minute to several hundred — the full 86k audit finishing in a few hours instead of days. Still report-only: nothing on the site is changed.

## Technical notes

- Migration: add `claimed_at`, `claimed_by`, `done_at` to `name_audit_names`, plus indexes; new RPC `name_audit_claim_batch(p_job_id, p_worker, p_limit)` using `FOR UPDATE SKIP LOCKED` to hand out disjoint blocks, and `name_audit_mark_done(p_job_id, p_idxs)`.
- Progress becomes `count(done_at)` rather than a single cursor; `processed_names` is refreshed from that count each batch so the existing UI keeps working.
- `supabase/functions/name-audit/index.ts`:
  - Replace the `gte('idx', processed)` batch read with the claim RPC; drop the leading-run cursor advance.
  - New `wikiBatchCheck()` using `action=query&titles=A|B|C&redirects=1&prop=extracts` (chunks of 40) for the clean/misspelling decision; keep the current single-name path only as fallback for chunk failures.
  - Stage C pool concurrency 2 → 6 with 429/5xx step-down; per-item limits kept.
  - `BATCH_NAMES` 40 → 120, `TIME_BUDGET_MS` 32s → 34s, worker cap unchanged (still inside the 50s function limit).
  - `start`/`resume` fan out `WORKER_FANOUT = 8` self-invocations; each worker re-fans one successor while unclaimed names remain, so the pool self-sustains without duplicating work.
  - Cache decisions per name in `bio_facts` under `namefix-v4` so future runs and the pre-write check reuse them.
- `src/components/settings/NameAuditButton.tsx`: add active-worker count to the progress line; keep auto-restart, pause/resume and CSV download as they are.
- No prompt, template, article or WordPress changes.
