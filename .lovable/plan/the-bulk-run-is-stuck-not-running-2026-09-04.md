# The bulk run is stuck, not running

## What the data shows

Job `c29d915e` (2,132 topics, 151 posts done, 0 failed):

- Its progress line last changed at **17:32:18** — over 10 minutes ago.
- The last post was saved at **17:28:22**. Nothing in the last 15 minutes.
- The generator (`generate-post`) last did anything at **17:34:50**.
- The bulk worker keeps starting up every ~5 minutes (17:35, 17:40) and then dropping out a couple of minutes later without writing any progress.

So the run is looping on start-up without picking the work back up. It is not finished and not making progress. It stopped while working on the topic "Sophocles Net Worth" during image search.

## Plan

1. Confirm which topic index the job is parked on and whether a half-written post exists for it, so restarting does not duplicate or skip it.
2. Nudge the job back into processing: reset it to the pending state and re-trigger the worker so it resumes from topic 143 of 2,132. The 151 posts already created are untouched.
3. Watch it for a few minutes to confirm the progress line, the done count and new posts all start moving again.
4. If it stalls again at the same point, look at why the restart drops out early (the worker is being cut off before it starts a topic) and fix that cause rather than restarting repeatedly.

## Technical notes

- Job id `c29d915e-cdfd-4a51-94f1-00ca3b681bb9`, `status = running`, `current_index = 142`, `use_batch = false`, no error recorded.
- `bulk-generate` logs show repeated `booted` → `Function shutdown triggered: early_drop` cycles with no work in between, which points at the self-continuation invoke aborting rather than a crash inside a topic.
- Restart path is the existing one: set `status = 'pending'`, clear `error`, invoke `bulk-generate` with `{ jobId }` — the same flow the "Restart" button in Bulk Job History uses. Resumption is index-based, so no already-generated topic is redone.
