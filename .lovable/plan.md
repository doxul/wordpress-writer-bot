# Fix the stuck duplicate scan and speed up both scans

Both scans stay report-only. No WordPress posts are changed.

## 1. Unstick the duplicate and spelling scan
- The scan keeps stopping at the step that finds couples pages (for example "Kurt Russell Goldie Hawn Net Worth"). It tries to check 3,000 pages at a time, and the database stops it partway through.
- Fix: check smaller pieces, starting at 500 pages. If a piece still times out, halve it and try again (down to 100 pages) instead of failing. Save progress after every piece so nothing is redone.
- The couples rule and all the matching rules stay exactly the same. Only the piece size changes.
- Restart the current scan from where it stopped. Its list of 79,965 published and scheduled posts is kept.

## 2. Speed up the duplicate scan
- This scan works from the post list it has already saved, so it barely touches the CineNetWorth site. It can run with more workers at once: 5 instead of 3.
- LiteScrape searches (which cost money) keep their current limits. This only speeds up the free work.

## 3. Speed up the quality check without overloading the site
- Right now each round reads only 10 articles from WordPress, at about 1–2% progress an hour.
- Change: read 40 articles per round in groups of 20, with 4 workers. That is at most 4 requests to the site at the same time, each spaced out. This is still light for WordPress.
- Safety: if the site answers slowly (over 5 seconds) or returns 429/503, the scan cuts back to 1 worker and waits before going faster again.
- Wikipedia lookups stay at 10 at a time. They don't touch CineNetWorth.

## 4. Check it
- Run the existing quality tests, plus a new test for the shrinking piece size.
- Watch both scans for a few rounds and confirm progress goes up and errors stop.
- Report the new speed and an estimated finish time.

## Technical details
- `name-audit/index.ts`: when `name_audit_mark_couples` times out, keep `p_limit` adaptive (starting at 500, halving down to 100) and save it in `groups.coupleLimit`. Raise `WORKER_FANOUT` from 3 to 5.
- `content-audit/index.ts`: `BATCH_POSTS` 10→40, `WORKER_FANOUT` 3→4, `WP_PAGE` stays 20. Track site response time and 429/503 on the job, and drop fan-out to 1 for about 60 seconds when the site is under strain.
- Keep the backoff helper local and tested, as `AGENTS.md` requires.
