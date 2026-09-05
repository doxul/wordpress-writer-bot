# The last bulk run did run — one real defect to fix

## What the records show

The most recent run started 10:21 UTC (15:21 Karachi) and finished at 10:24:57:

- 11 of 11 topics completed, 0 failed, 0 skipped
- all 11 posts published to WordPress (ids 122059–122069)
- every post got a landscape photo, all vision-approved
- Searlo credits per post: 3, 4, 7, 8, 9, 11, 13, 13, 13, 14, 14 (avg ~10)

Nothing newer was ever started: there is no job record created after 10:21, and the browser activity captured just now shows only the normal "any active job?" checks — no start request. So no run failed to launch; the last one completed in about three minutes.

## The one thing that is wrong

The post titled "laurent and arry-bourgeois net worth" still carries the misspelling. The name-correction step that was added for lesser-known people did not take effect on this run, so the title and page were built with "Arry" instead of "Larry".

The cause is not yet confirmed — the generator's own run logs for that window are no longer retained, so the plan starts by proving it rather than guessing.

## Plan

1. Confirm whether the name-correction step runs at all on the bulk path: call the generator directly with "Laurent and Arry Bourgeois Net Worth" and read the name-fix log line and the returned correction field.
2. Depending on what that shows, fix the cause — either the step is not reached from the bulk route, or the Wikipedia lookup is rejecting the correct title (word-count and hyphen handling are the likely suspects, since the topic contains a hyphen and a two-person name).
3. Re-check with two topics: the misspelled one (must come out as "Laurent and Larry Bourgeois") and a well-known one such as "Tom Cruise Net Worth" (must stay untouched).
4. Regenerate that single post with the corrected name and update it on WordPress. Its existing web address stays the same unless you want a new one.

Nothing else about prompts, layout, images or the other 10 posts changes.
