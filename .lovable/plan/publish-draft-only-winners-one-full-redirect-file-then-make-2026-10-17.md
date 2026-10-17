# Publish draft-only winners, one full redirect file, then make every redirected page private

## Starting point (your files)
- `cinenetworth-redirects-import.csv`: 8,449 redirects, all to published winners, no loops, no duplicate sources.
- `cinenetworth-draft-only-groups.csv`: 95 groups (195 pages) where nothing is published — 95 winners and 100 redirected pages.

## Step 1 — Publish the 95 draft-only winners
Each "Keep as winner" page in the draft-only list is set to published on CineNetWorth. Its old status is saved first so it can be undone. Any winner that fails to publish is listed, and its group's redirects are left out of the final file so nothing points at a missing page.

## Step 2 — One complete redirect file
`cinenetworth-redirects-all.csv` = your 8,449 rules + the 100 new rules from the draft-only groups (only for winners that published). Same format: `source, target, regex 0, code 301`, relative paths. Checked again for loops, chains and duplicate sources before handing over. You import this one file into the Redirection plugin.

## Step 3 — Make every redirected page private
After you confirm the import, a background run sets all redirected pages to private in batches of 100 with pause/resume:
- 7,682 published, 15 scheduled and 749 drafts from your file
- the 100 redirected pages from the draft-only groups
- the 3 already-private pages are skipped

Each page's original status is saved so it can be reverted. Nothing is deleted, winners are never made private.

## Step 4 — Results
A CSV listing each page, old status, new status and any failures, plus a spot-check that sample old URLs give a 301 to the winner.

## Technical notes
- Resolve `wp_post_id` by slug via the site REST API (posts, then pages, `status=any`).
- Winner publishing: direct REST `POST {status:'publish'}`, logged in a `post_merge_jobs` row (mode `publish-winners`) with `post_merge_actions` holding original status.
- Privatize: new `post_merge_jobs` row with `post_merge_actions` (role `loser`, `post_status` = original, `winner_url`), run by the existing `post-merge` worker in non-revert mode. No app code changes.
