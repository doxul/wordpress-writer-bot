# Fix the paused GLM 5.3 bulk run

## Confirmed cause

- The current job has three failed topics: John Wick, Keanu Reeves, and Pamela Anderson.
- Every failure is the same: GLM 5.3 Flash was cancelled by our own 45-second timer (`AI_TIMEOUT ... exceeded 45000ms`). This is not a Z.ai rate-limit, balance, or invalid-key error.
- Each topic was retried three times, but every attempt used the same 45-second cutoff, so the retries could not solve it.
- The job is paused with its position still at the beginning. The saved job does not contain the automatic “five consecutive failures” pause message, so the current pause was not triggered by that rule.

## Changes

1. Remove the artificial 45-second cancellation from Z.ai writing and multi-turn calls. Let GLM 5.3 Flash finish for as long as it needs, while retaining explicit cancellation only when the user stops a run.
2. Keep Z.ai response retries for genuine 429 and temporary 5xx responses, honoring `Retry-After`; keep 401 and 402 terminal.
3. Stream Z.ai writing responses and assemble the returned text before continuing. This keeps data flowing during longer generations instead of showing a dead wait or losing completed, billable work.
4. Reduce regular Z.ai bulk generation from three simultaneous posts to one post at a time. The writing sections inside one post can still run in parallel, preserving output quality while avoiding a burst of many simultaneous GLM calls.
5. Treat any legacy `AI_TIMEOUT` failure as retryable when an existing paused job resumes, and remove that topic’s saved failure entry after it succeeds. Existing published-post duplicate protection remains in place.
6. Improve the activity text so a long Z.ai call shows that writing is still in progress rather than looking stalled.

## Recovery and verification

- Deploy the updated generator and bulk worker.
- Resume this same five-topic job; do not create a new job.
- Confirm the three timed-out topics are retried, successful topics are not duplicated, and failed entries disappear as each topic succeeds.
- Verify the job completes without 45-second cancellations and report the final completed/failed counts plus Searlo credits used per post.

## Technical scope

- Update the Z.ai request handling in `generate-post` and Z.ai pacing/recovery in `bulk-generate`.
- No template, prompt, article layout, Searlo order, Searlo budget, database schema, or WordPress publishing behavior will change.
