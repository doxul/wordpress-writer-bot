# Merge the remaining duplicate groups, in batches of 100

## What runs

The test covered 20 groups. The finished name audit has 11,458 groups in total, so about 11,438 remain across the 25,075 flagged posts.

- Winners are picked only from your newly uploaded all-time traffic export (`pages-table_all_time.csv`) — most views, then most visitors, then a published page, then the shortest clean URL.
- Losers are set to private on the site and get a permanent 301 to the winner. Nothing is ever deleted.
- Still skipped: money-amount-only groups (100k, 500k net worth, etc.), spouse/partner pages, and relative/estate pages.
- Work runs in batches of 100 groups with pause, resume and auto-restart, so it survives tab closes and continues where it stopped.

## Final CSV

One file built from the same 25,075-row audit report, with your traffic columns kept and two new columns added directly after them:

- `merge_outcome` — `winner`, `redirected`, or the skip reason (`skipped_number_group`, `skipped_relative`, `not_in_group`)
- `redirect_target` — the winning URL each redirected post now points to

Plus a separate Redirection-plugin import file with every `source, target, url, 301` rule, so you can import all redirects in one go.

## Steps

1. Start a full merge job from the finished audit, batch size 100, using the uploaded all-time traffic file.
2. Let it run through all remaining groups, monitoring progress in Settings and auto-restarting on stalls.
3. Spot-check a sample of live URLs (loser returns 301, winner returns 200).
4. Produce the two CSVs and hand them over.

## Technical notes

- Reuses `post-merge` worker, `post_merge_jobs` / `post_merge_actions`, and the existing `MergeDuplicatesButton` panel; the CSV export gains the two extra columns joined by slug and WordPress post ID.
- Traffic comes exclusively from the uploaded file; no cached `post_traffic_stats` fallback.
- The 20 already-merged test groups are reused as-is and included in the final report.
