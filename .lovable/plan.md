## Why it's slow

For the current job (`c347930b…`, joke template, paused at 4/10):

- **Serial processing**: previous fix set `effectiveBatchSize = 1` for joke templates in `bulk-generate`. Posts run one at a time.
- **Round 2 is wasted**: `generate-post` runs up to 2 rounds, but logs show round 1 already returns 44, 83, 119 jokes — well past the 50-joke target. Round 2 adds ~8–10s with no real benefit.
- **Inter-batch delay fires every post**: `INTER_BATCH_DELAY = 4000ms` was tuned for batches of 2. With batch size 1, it adds 4s between every single post.
- **Self-continue overhead**: function hits its internal 344s wall-clock window, shuts down, recovery re-claims the job, re-runs duplicate scan (~5–10s).

## Proposed speedup (joke template only — other templates untouched)

### 1. `supabase/functions/generate-post/index.ts` — joke loop
- Add an **early exit after round 1** when `allJokes.length >= 40` (close enough to the 50 target). Round 2 only runs if round 1 fell short.
- Keeps the 2-round cap and 100s wall-clock as a safety net. No prompt, layout, or output changes.

Expected: most joke posts finish in **8–12s** instead of 20–25s.

### 2. `supabase/functions/bulk-generate/index.ts` — pacing for joke jobs
- Restore **parallelism = 2** for joke templates (safe now that each post is ~10s with a 45s per-call timeout — two in parallel still finish in ~15s, well under the 150s idle limit).
- Reduce `INTER_BATCH_DELAY` to **1000ms** when template type is `joke` (no rate-limit concern at this throughput; Mistral handled 2-parallel fine before).
- Keep `INTER_TOPIC_DELAY = 1500ms` (light pacing within a batch).

Expected throughput for a 10-topic joke job: **~60–90s total** instead of 5+ minutes. Function finishes within one invocation, no self-continue / re-scan overhead.

### 3. Unstick / restart the current job
- Job is `paused` at index 4. After deploying the changes, restart it from the UI; it resumes at index 4 and processes the remaining 6 topics under the new pacing.
- No DB migration needed — `paused` is a normal resumable state.

## Out of scope (untouched)
- Locked Joke Template prompt, card markup, voting, theme colors, fonts.
- All other templates (Listicle, Recipe, Article, Info List, Fashion News) — their parallelism, delays, retry logic, and generation pipelines remain exactly as they are.
- AI provider/model selection — still Mistral `open-mistral-nemo` as configured on the job.
- The 45s per-call AI timeout added in the previous fix stays in place.

## Verification
- Trigger a fresh 10-topic joke job, watch `bulk-generate` logs:
  - `PARALLEL_BATCH_SIZE=2` lines for joke template
  - Each post log shows `Joke round 1: +N` and no round 2 (when N ≥ 40)
  - Job completes in a single function invocation (no `Self-continuing job` / no `Successfully recovered stuck running job`)
- Confirm published posts on `thejokefactory.org` still render the full card grid with 40–80 jokes and voting works.
