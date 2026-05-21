## Why the job is stuck

The `bulk-generate` job for the Joke Factory is not actually frozen — it's caught in a timeout/retry loop:

1. The Joke Template (locked) uses sequential joke-generation rounds against Mistral `open-mistral-nemo`. Each round returns ~19–35 jokes and takes ~8–15s.
2. Reaching the 50-joke target often requires 3+ rounds → frequently exceeds the **150s idle timeout** of `generate-post`.
3. `bulk-generate` processes **2 topics in parallel**, so both joke topics time out simultaneously → 3 retries each → wall-clock shutdown of `bulk-generate` → recovery invocation re-claims the job → same pattern repeats.

Evidence from logs:
```
Joke round 1: +19 (total 19)
Joke round 2: +19 (total 38)   ← still under 50, would need round 3
... 150s passes ...
Generate-post returned 504: IDLE_TIMEOUT (150s)
Retrying topic "dad jokes" (attempt 2/3)...
Function shutdown triggered: wall_clock
```

## Fix plan

Two-part fix, keeping the locked Joke Template output (50 jokes, card layout, prompts) **unchanged**.

### Part A — Unstick the current job (immediate)

1. Mark the active stuck job (`e4c43cf5-...`) as `failed` with a clear error so auto-recovery stops re-claiming it.
2. User can then restart it from the UI after Part B is deployed.

### Part B — Prevent the timeout loop (joke template only)

In `supabase/functions/generate-post/index.ts`, joke branch only:

1. **Ask for more jokes per round** — bump the per-round request from ~50 to a higher number (e.g. 80) so we typically finish in **1 round** instead of 3+. Mistral Nemo handles this within ~15–20s.
2. **Cap total rounds at 2** (hard ceiling) and break the loop as soon as `total >= target`, even mid-round, so the function returns in <60s in the worst case.
3. **No prompt/structure/layout changes** — only the requested count and loop bound. Output (50 final jokes, dadjokes card layout, theme colors) stays identical.

In `supabase/functions/bulk-generate/index.ts`:

4. **Reduce parallelism to 1 when template type is `joke`** (other templates keep current `PARALLEL_BATCH_SIZE=2`). Joke posts are heavier per call; serial processing keeps each well under the 150s window and prevents both slots stalling at once.

### Out of scope (locked / untouched)

- Joke prompt text, card markup, theme colors, voting, layout — all locked.
- Other templates' parallelism, retry logic, or generation pipeline.
- Bulk job scheduling, duplicate check, and auto-recovery behavior.

### Verification

1. Restart the Joke Factory bulk job (14 topics).
2. In `generate-post` logs: each post should complete in 1–2 rounds, well under 150s, no `IDLE_TIMEOUT` 504s.
3. In `bulk-generate` logs: batches show `1 topic(s)` for joke template, no `wall_clock` shutdowns mid-batch.
4. Confirm published posts on `thejokefactory` still show full 50-joke layout with cards and voting (locked output preserved).

### Technical notes

- Current joke loop in `generate-post` runs `while (jokes.length < target && rounds < MAX)`; change is just `MAX = 2` + bigger per-round `count` in the joke prompt parameter (the `{topic}` and structural prompt stay the same).
- `bulk-generate` already reads `template.type`; gate parallelism with `const batchSize = template.type === 'joke' ? 1 : PARALLEL_BATCH_SIZE`.
- The stuck-job unstick is a one-off `UPDATE bulk_generation_jobs SET status='failed', error='...' WHERE id='e4c43cf5-...'` (done via migration or direct admin write — no schema change).
