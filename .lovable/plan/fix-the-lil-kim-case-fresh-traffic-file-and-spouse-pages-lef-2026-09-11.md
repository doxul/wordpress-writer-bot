# Fix the Lil Kim case: fresh traffic file and spouse pages left alone

## What went wrong

Nothing guessed the numbers — the merge used the traffic file already uploaded, and in that file
`/lil-kim-net-worth/` has 4 views and `/rapper-lil-kim-net-worth/` has 11. So the rapper page won.
Your 38 vs 20 figures are newer than that file, so the winner was picked on out-of-date traffic.

The same group also merged `/lil-kim-husband-net-worth/` into the person page. Husband, wife and
partner pages were never on the excluded list, so they were treated as duplicates.

## What changes

1. **You upload a fresh traffic export**, and the merge always re-reads winners from the newest file
   you upload — no cached numbers, no site-side reading. The panel shows the file name and row count
   so it is obvious which numbers are in play.
2. **Spouse and partner pages are excluded**, like mother, sister and the rest: husband, wife,
   spouse, partner, boyfriend, girlfriend, fiance, fiancee, ex-husband, ex-wife, ex, married,
   marriage, divorce, wedding. They stay as their own posts and never join a person's group.
3. **The 20-group test run is re-checked against the new file.** For every group where the winner
   changes, the old winner becomes a redirected loser and the page that should have won is set back
   to its original status on the site and removed from the redirect list. Spouse pages caught in the
   test (for example Lil Kim Husband) are published again and dropped from the redirects.
4. **Fresh files afterwards**: a corrected redirect import file and a corrected report, so you never
   import the wrong rules.

Number-only groups stay skipped, as agreed. Still no post is deleted — losers only become private.

## Order of work

1. You upload the new 90-day traffic export.
2. Apply the spouse exclusion and the newest-file-wins rule.
3. Recompute the 20 test groups, undo the wrong privates on the site, apply the correct ones.
4. Hand you the corrected redirect and report files to check before the remaining groups run.

## Technical notes

- `src/components/settings/MergeDuplicatesButton.tsx`: add `SPOUSE_WORDS` to the derivative filter
  used when building groups (alongside the existing relatives and money/legacy terms), and drop the
  `post_traffic_stats` fallback so an uploaded file is required for a run; keep `isNumericOnlyGroup`.
- Winner rule unchanged: views, then visitors, then published, then shortest slug, then alphabetical.
- Re-check pass over job `34462bfb-9990-417a-8582-1559adde3859`: recompute winners per `group_key`
  from the new file; for changed winners, `POST {status:<original>}` to the old loser and
  `{status:"private"}` to the new loser through the site's REST API, then update the `post_merge_actions`
  rows (`role`, `winner_slug`, `winner_url`, `action`, `applied_at`) and the job counters.
- Excluded spouse rows are set to `skipped_relative` and restored to their original status.
- Redirect and report exports rebuilt from the updated action rows.
