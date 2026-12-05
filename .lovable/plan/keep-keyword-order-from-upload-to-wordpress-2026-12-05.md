# Keep keyword order from upload to WordPress

## Goal
Every keyword gets a number (1, 2, 3 …) in the order it was pasted. Generation, DeepInfra batches and WordPress publishing all follow that number, in groups of 100: 1–100 first, then 101–200, and so on.

## What changes for you
- Topics page: each keyword shows its number (#1, #2 …). New uploads continue numbering after the last keyword already on that website.
- Keywords dropped by the duplicate or quality check don't use up a number, so numbers stay continuous.
- Bulk Generate: topics are always picked lowest number first. Each DeepInfra batch holds the next 100 numbers in a row.
- Publishing: a post is published or scheduled only once every lower-numbered post in its group is done (published, skipped or failed). A post that needs a repair holds the ones after it instead of letting them jump ahead.
- Scheduled times go up with the number, so the WordPress timeline matches your list.

## Steps
1. Check the current state first: confirm whether bulk upload saves a number for each keyword today, and how existing keywords are ordered.
2. Number new uploads in paste order, starting after the site's highest existing number.
3. Give existing keywords without a number one, based on when they were added (oldest = lowest), per website.
4. Show the number on the Topics list and sort by it.
5. Bulk Generate: load and send topics by number, groups of 100.
6. Publish in number order inside each group, holding later posts until earlier ones (including repairs) finish.
7. Test, then run a small private test to check WordPress order.

## Technical details
- `topics.sort_order` (exists, indexed per user) becomes per-site; add index `(site_id, sort_order)`. Backfill nulls with `row_number() over (partition by site_id order by created_at, id)` offset after the site's max.
- `Topics.tsx` bulk add: fetch `max(sort_order)` for site, assign `max + i + 1` to the kept lines in paste order, insert in that order. Boy/girl splits take consecutive numbers.
- `BulkGenerator.tsx` already orders by `sort_order`; make the site-keyed paging use `sort_order, id` and submit topics in that order (no reshuffle).
- `bulk-generate`: `topic_index` follows job topic order (= sort_order). Windows stay 100 contiguous topics. In the assemble phase, publish rows in `topic_index` order and stop at the first row still `needs_repair`/`submitted`/`carried`; later rows wait (stay returned) until it settles. Carry-over rows keep their original index; if a row is carried to the next batch, the publish cursor waits for it, with failure after the existing 2-carry limit releasing the queue.
- Scheduling: slot time computed from the post's position in order, not completion time.
- Tests: small tested helper `publish-order.ts` (`nextPublishable(rows)`) — rows publish only after all lower indexes are terminal; one test for repair hold, one for carry hold, one for failed releasing. Vitest for numbering continuation on upload.
- AGENTS.md rule recording the in-order publish cursor.
