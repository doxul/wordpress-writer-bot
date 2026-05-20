## Problem

When bulk-adding topics in the Topics tab, the order you paste them in is lost. The Topics tab reloads them from the database in a different sequence.

**Root cause:** All rows in a bulk insert get the same `created_at = now()` (one transaction, same millisecond). `useCloudSync.ts` (line 116) sorts topics with `.order('created_at', { ascending: true })` only — no stable tiebreaker. Topic IDs are random UUIDs, so when timestamps tie, Postgres returns them in an unpredictable order. That's why a freshly pasted block of joke topics comes back shuffled.

Previous "fix" was for the *processing* order in `bulk-generate` (preserved via `topics` JSONB array index), not the display order in the Topics tab.

## Fix

Add a stable per-row ordering signal so paste order is preserved end-to-end.

### 1. Database — add a `sort_order` column to `topics`

- Migration adds `sort_order bigint` (nullable, default null).
- Backfill existing rows with `extract(epoch from created_at) * 1000000 + row_number()` so current data keeps roughly current order.
- Add index on `(user_id, sort_order)` for fast ordered reads.

### 2. Bulk insert — assign monotonically increasing `sort_order`

In `src/stores/appStore.ts` `addTopicsBulk`:
- Before inserting each batch, compute a base value = `Date.now() * 1000`.
- Assign `sort_order = base + index` to each row in paste order.
- Single `addTopic` also sets `sort_order = Date.now() * 1000`.

This guarantees: later additions sort after earlier additions, and within one bulk paste, line 1 sorts before line 2.

### 3. Load — order by `sort_order` then `created_at` as fallback

In `src/hooks/useCloudSync.ts` (topics paginated read):
- Change `.order('created_at', { ascending: true })` to `.order('sort_order', { ascending: true, nullsFirst: false }).order('created_at', { ascending: true })`.

### 4. Local state — append in given order

`addTopicsBulk` and `addTopic` already append in array order to local state, so no change needed there; the fix matters on reload.

## Out of scope

- Joke generation order (already preserved separately in `bulk-generate`).
- Topics tab grouping by site (kept as-is).
- Keyword-chip order inside a single topic (not the reported issue).
- Any template/prompt/layout changes.

## Verification

After deploy:
1. Bulk-paste 5 topics into the Joke Factory site in a known order.
2. Reload the page.
3. Confirm the Topics tab lists them in the exact pasted order.
4. Add 2 more, reload, confirm they appear at the end in paste order.
