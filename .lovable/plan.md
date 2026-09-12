# Put every merged page back the way it was, and clear the redirects

## What will be restored

The merge recorded each page's original state before touching it, so nothing has to be guessed.
Across the two applied runs there are **12,415 pages** currently set to private that need reverting:

- 11,399 were **published**
- 1,016 were **scheduled** (future-dated)
- 1 was already private before the merge, so it stays private
- 9 pages failed during the merge and were never changed, so they are left alone
- The 58 pages from the cancelled run were already put back earlier

Winners were never modified, so they are untouched here too.

## How the restore runs

A **Revert merge** button appears next to Merge duplicates in the CineNetWorth settings card. It
works exactly like the merge itself: batches of 100 pages, live progress, pause/resume, and it keeps
running in the background if the window is closed.

For each page it sends its recorded original status back to the site. Two details:

- Scheduled pages whose date has since passed will be set back to scheduled; WordPress may publish
  them immediately because the date is in the past. Anything that lands that way is listed at the end
  so you can re-schedule those by hand if you want.
- Every reverted page is marked in the records so re-running the button never double-processes.

At the end you get a CSV listing each page, the status it was restored to, and any failures.

## Removing the redirects

The redirects were never created by this app — they exist only because you imported the
`cinenetworth-redirection-import.csv` file into the Redirection plugin. To remove them:

1. On your site go to **Tools → Redirection → Redirects**.
2. The imported rules all landed in one group (the group you chose during import). Pick that group
   in the group filter at the top.
3. Tick the **select-all** checkbox, choose **Delete** in the bulk action dropdown, and apply. The
   list is paginated — set "per page" to 200 in Screen Options to clear it faster, and repeat until
   the group is empty.
4. If they were imported into an existing group mixed with older rules, tell me and instead I will
   give you the exact source-URL list so you can delete only those, or you can sort by "Last
   accessed"/date added and remove the batch added that day.
5. Afterwards flush the Redirection cache (Redirection → Options → "Reset" is not needed; just
   confirm a couple of the old URLs return 200 again).

I can also spot-check a sample of URLs afterwards and confirm each one loads normally instead of
redirecting.

## Technical notes

- Source of truth: `post_merge_actions.post_status` (`publish` / `future`), filtered to
  `role = 'loser'` and `action = 'redirected'` for jobs `2040ecf6-…` and `34462bfb-…`.
- New `action: 'revert'` branch in `supabase/functions/post-merge/index.ts`: leased worker, batches
  of 100, concurrency 5, `POST /wp-json/wp/v2/posts|pages/<id>` with `{status: <post_status>}`,
  falling back to `pages` on a 404 exactly as `setPrivate` does. Marks rows `action = 'reverted'`
  with `http_status` / `error` / `applied_at`.
- New `post_merge_jobs` row with `mode = 'revert'` to carry progress counters, so the merge job rows
  stay intact as history.
- `MergeDuplicatesButton.tsx` gains the revert control, progress display, and the results CSV export.
- No changes to generation, prompts, templates, or the name-audit scan (which keeps running).
