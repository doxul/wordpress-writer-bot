## Goal

Stop the bulk job from tripping the Lovable AI Gateway rate limit (the cause of the 5-consecutive-failure auto-pause). Keep `gemini-2.5-flash` (or whichever model the user selected) so article quality is unchanged — only change pacing and retry behavior in `supabase/functions/bulk-generate/index.ts`.

## Root cause recap

Current pacing in `bulk-generate/index.ts`:

```
PARALLEL_BATCH_SIZE   = 3      // 3 topics generated concurrently
INTER_TOPIC_DELAY     = 500ms  // stagger inside a batch
(no delay between batches)
MAX_RETRIES           = 1      // immediate retry on any failure
```

Each topic calls `generate-post`, which internally fans out to the LLM many times (bio extraction, alias resolution, main article, etc.). 3 topics × many calls = bursty traffic that hits the gateway 429 ceiling, all 3 fail, retry fires immediately into the same throttled window, all retries fail → 5-in-a-row → job auto-pauses.

## Changes (all in `supabase/functions/bulk-generate/index.ts`)

### 1. Reduce burst concurrency

```
PARALLEL_BATCH_SIZE: 3 → 2
INTER_TOPIC_DELAY:   500ms → 1500ms
```

Cuts peak in-flight LLM calls by ~33% and spreads them over 3s instead of 1s.

### 2. Add a cooldown between generation batches

New constant `INTER_BATCH_DELAY = 4000` (ms). After each `Promise.all(pipelinePromises)` resolves (around line 1246), `await new Promise(r => setTimeout(r, INTER_BATCH_DELAY))` before the next batch. Lets the gateway's per-minute window recover.

### 3. Smarter retry with backoff on rate-limit errors

Currently `MAX_RETRIES = 1` and the retry fires immediately. Change retry logic to:

- Detect rate-limit errors by checking the error string for `Rate limits exceeded`, `429`, or `rate limit`.
- On a rate-limit error, wait **15s** before the retry (instead of immediate).
- On other errors, keep the existing immediate retry.
- Bump `MAX_RETRIES` to **2** so a topic gets one immediate retry plus one delayed retry — only for rate-limit cases.

### 4. Looser auto-pause threshold for rate-limit failures

Today: 5 consecutive failures → pause.

Change to:
- If the last 5 consecutive failures are **all** rate-limit errors, wait 60s, then resume the same batch automatically (one "cooldown reset" per run).
- Only auto-pause if the consecutive failures include non-rate-limit errors, or if the cooldown reset has already fired once this run.

This means a transient gateway throttle no longer requires the user to manually click Restart.

### 5. Surface what happened in the job error message

When auto-pause does fire, set `error` to one of:

- `"Paused: AI Gateway rate limits exceeded repeatedly. Wait a few minutes and click Restart."` (rate-limit case)
- `"Paused: 5 consecutive non-rate-limit failures. Check API credentials, WordPress, or template."` (current generic message)

So the history table tells the user whether to wait or to investigate.

### 6. (Optional, no UI changes) Log the new pacing on each batch

`console.log` shows current `PARALLEL_BATCH_SIZE`, `INTER_TOPIC_DELAY`, `INTER_BATCH_DELAY` once at job start so future log reviews are unambiguous.

## Throughput impact

Rough math on a 990-topic queue:

- Current best case (no failures): ~3 topics / 500ms stagger ≈ ~12s/batch of 3 → ~66 min for 990.
- New best case: 2 topics / 1.5s stagger + 4s cooldown ≈ ~16s/batch of 2 → ~132 min for 990.

So ~2× slower per run, but each run actually finishes instead of pausing at index ~222. Net throughput goes **up** because the user no longer has to babysit and restart.

## Out of scope

- No model switch — `gemini-2.5-flash` (or whichever the job was started with) stays. Article quality and bio cascade behavior are unchanged.
- No DB schema, no UI changes, no frontend changes.
- No template, prompt, or `generate-post` edits.

## Files

- `supabase/functions/bulk-generate/index.ts` (constants near line 15–26, retry block, generation-batch loop near line 1175–1300, auto-pause block near line 1281)

## Deploy + verify

1. Deploy `bulk-generate`.
2. Click **Restart** on the currently paused job. It will resume at index 222 with the new pacing.
3. Watch edge logs for: fewer `Rate limits exceeded` errors, presence of new `Cooling down 15s before retry…` / `Cooling down 60s before resume…` messages, and the job progressing past the previous failure cluster.
