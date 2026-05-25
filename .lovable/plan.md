# Speed up bulk generation (no quality/error trade-off)

## Where the time actually goes today

In `supabase/functions/bulk-generate/index.ts` the per-run loop is already pipelined (generate + WP publish run together per topic, in parallel batches). The remaining slack is in **idle waits** and **how often the function self-continues**, not in the AI calls themselves. So we can shave wall time without touching prompts, models, templates, or the cache preamble.

Current tuning (lines 25–43):

```text
PARALLEL_BATCH_SIZE        = 5
INTER_TOPIC_DELAY          = 400 ms   (stagger inside a batch)
INTER_BATCH_DELAY          = 1500 ms  (cooldown between batches)
MAX_TOPICS_PER_RUN         = 18       (then self-continue)
DUPLICATE_CHECK_BATCH_SIZE = 15
```

Per ~18-topic run, that's ~3 batches × 1.5s inter-batch + 5 × 400ms stagger inside each batch = ~6–8s of pure waiting per run, plus a full cold-start + template-load every 18 topics.

## What I want to change

All edits are in `supabase/functions/bulk-generate/index.ts` constants/conditions. No changes to `generate-post`, prompts, enforcer, templates, AI provider routing, or DB schema.

### 1. Trim idle delays (safe defaults)

- `INTER_TOPIC_DELAY`: **400 → 200 ms**. Still staggers 5 parallel AI calls over ~1s so we don't fire them in the exact same tick (which is what triggers AI Gateway 429s).
- `INTER_BATCH_DELAY`: **1500 → 750 ms** as the *base*, but make it **adaptive** (see #2).

### 2. Adaptive inter-batch cooldown

Today we always sleep `INTER_BATCH_DELAY` between batches "to give the rate-limit window time to recover" — even when the previous batch had zero rate-limit hits. Change to:

- If the just-finished batch had **0 rate-limit failures** → skip the cooldown entirely (just continue).
- If it had **any rate-limit failure** → keep the full cooldown (use the existing 1500 ms, not the reduced base).
- Existing 60s `RATE_LIMIT_COOLDOWN` after 5 consecutive 429s stays untouched.

This is the biggest win on healthy runs: removes ~1.5s × N batches of pure idle time, and *increases* backoff exactly when we actually need it.

### 3. Bigger per-run topic budget

- `MAX_TOPICS_PER_RUN`: **18 → 30**.

Each self-continue costs a fresh function cold start + template fetch + duplicate scan re-init (~5–10s of overhead). The 5-minute hard execution budget (`MAX_EXECUTION_TIME`) and existing mid-run time checks already protect against overrun, so raising the cap just amortizes that overhead over more topics without removing the safety net. If a run hits the time wall first, behavior is unchanged (it still pauses and self-continues from `lastCompletedIndex + 1`).

### 4. Larger duplicate-scan burst

- `DUPLICATE_CHECK_BATCH_SIZE`: **15 → 25**.

These are read-only WordPress lookups already issued via `Promise.all`. 25 parallel HEAD/search calls is well within WP REST tolerance and shortens the pre-generation phase noticeably on jobs with many already-published topics.

### 5. Joke template: leave alone

The joke path already runs with its own faster knobs (`effectiveBatchSize = 4`, `effectiveInterBatchDelay = 500`). I won't touch those — they were tuned around the 50-jokes-per-round loop.

## What I'm explicitly NOT changing

- Locked templates, prompts, cache preamble, custom user prompts.
- `enforceDescriptionLimits` / `cleanDescription`.
- AI provider, model, or call shape (so Mistral prompt-cache hit rate is unchanged).
- WP publish retry logic / media upload retries.
- Per-topic generate timeout (`GENERATE_POST_TIMEOUT = 300000`) and `MAX_EXECUTION_TIME` budget.
- `PARALLEL_BATCH_SIZE` stays at **5**. I considered bumping to 6–7, but that materially raises 429 risk on `ministral-3b` during peak hours — outside "no errors" guarantee.

## Expected impact

For a typical 50-topic Browens job with low rate-limit pressure:

- Idle-time savings inside a run: ~`(N_batches − 1) × 1.5s` + `~1s` of stagger = roughly **8–15 s shaved per 18-topic run**.
- Self-continue overhead: ~`(50/18) − (50/30) ≈ 1` fewer cold start = **~5–10 s** saved.
- Duplicate scan: a few seconds on jobs with lots of pre-existing posts.

Net: roughly **15–30% faster wall time** on healthy jobs, with no change to AI output quality and no increase in concurrent load on either AI Gateway or WordPress.

If rate-limit failures appear, adaptive cooldown automatically reverts to today's backoff for the affected batch, so error-rate should be the same or lower than current.

## Verification after deploy

- Run one bulk job and confirm in `bulk-generate` logs:
  - "Generating batch" lines are closer together when no 429s.
  - Full 1500 ms cooldown still appears after any rate-limit hit.
  - Self-continue triggers later (around index 30 instead of 18).
- Compare `published_count` / `failed_count` against a recent comparable job to confirm no regression.
