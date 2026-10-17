# Redirect and make private the pages from your v15 checked files

## What I read in your files
Only the main group sheets count ("people", "two-people", "shows-topics"). "Not grouped" and "Pages to rename" are left alone.

- People: 7,927 pages marked "Redirect to winner"
- Two People: 207
- Shows/Topics: 415
- **Total: 8,549 pages to redirect**, each with a winner URL. Winners are never touched.

## Step 1 — Redirection plugin import file
One CSV with `source, target, regex, code` (301), relative paths like `/shaquille-o-neal-net-worth/ → /shaquille-oneal-net-worth/`. Before writing it I check:
- no page is both a winner and a redirected page (no loops or chains)
- every target is a "Keep as winner" page in your files
- no duplicate source URLs

Any conflict is listed for you instead of guessed. You import this file first.

## Step 2 — Set redirected pages to private
After you confirm the import, a background run sets those 8,549 pages to private on CineNetWorth in batches of 100. It saves each page's current status (published, draft, scheduled or private) so everything can be put back later. Nothing is deleted. Pages already private (3) are skipped. Draft and scheduled pages (864) become private too — tell me if you want them left as they are.

## Step 3 — Results
A CSV listing each page, its old status, new status and any failures. I spot-check a few URLs to confirm a 301 to the winner.

## Technical notes
- Load the rows into a new `post_merge_jobs` row with `post_merge_actions` (role `loser`, `post_status` = original, `winner_url`), resolve `wp_post_id` by slug via the site REST API, then run the existing `post-merge` worker (non-revert mode). No code changes needed beyond loading data.
