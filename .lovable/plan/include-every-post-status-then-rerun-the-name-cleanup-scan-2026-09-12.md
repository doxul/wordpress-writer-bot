# Include every post status, then rerun the name cleanup scan

## Goal

The current scan covers 89,992 pages: 86,045 published, 3,924 scheduled, 23 private. No drafts or pending pages are in the list. Include everything on cinenetworth.com regardless of status, then start the scan again from scratch.

## What happens

1. **Refresh the full page list from the site.** The page collector already asks the site for published, scheduled, draft, pending and private pages — the stored list is simply out of date, so no drafts appear. Running a fresh sync pulls in every draft and pending page.
2. **Report the new totals** broken down by status, so you can confirm the draft pages are now included before the scan runs.
3. **Start a fresh scan** over the complete list, with every rule active: wrong-name/lookalike matching, typo and reverse-name matching, filler and number stripping, relative/estate protection, protected couples pages, and money-figure duplicates and near-duplicates.
4. **Report-only.** Free checks only, no paid searches, and nothing on the site is changed. You review the report before any merge or redirect.

## Notes

- Draft and pending pages have no traffic history, so if a later merge round runs, they can never be chosen as the page to keep — they can only ever be flagged as duplicates for your review.
- The scan continues in the background even if you close the window; the watchdog resumes it if a step stalls.
- Any pages deleted or trashed on the site since the last sync drop out of the refreshed list automatically.

## Technical detail

- Kick off `sync-wp-slugs` for site `b845ee0b-0e52-4750-b9cc-12f217a6b5f7` and let it run to completion, then count `wp_slug_cache` rows grouped by `status` to verify `draft`/`pending` presence.
- Start `name-audit` in `regroup` mode so the prior job is archived and a new job re-stages slugs, couples marking, linking, verification, lookalike and amount passes over the refreshed cache.
- No edge-function code changes are expected; if the site rejects mixed-status paging, fall back to per-status paging in `fetchPage`.
