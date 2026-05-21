# Why bulk generation is slow + how to fix it

Looking at the actual code and the latest logs, the slowness is **not** the AI model itself — it's the orchestration around it. Five concrete things stack up.

## Where the time actually goes

Latest run (`7c94abf0...`, 10 dad‑joke topics):

```text
PARALLEL_BATCH_SIZE=2  → only 2 topics run at once
INTER_TOPIC_DELAY=1500ms  → 1.5s stagger inside each batch
INTER_BATCH_DELAY=4000ms  (1000ms for jokes)
MAX_TOPICS_PER_RUN=18, MAX_EXECUTION_TIME=50s  → function self-restarts mid-job
```

Per joke topic (from `generate-post` logs):
- Round 1 attempt 1 ≈ 21s → unparseable → attempt 2 ≈ 22s → unparseable → attempt 3 ≈ 22s → unparseable → "nudge" call ≈ 3s → still 0 jokes → bulk-generate retries the whole topic.
- One "dad jokes" topic burned ~90s producing **zero jokes** before the retry that finally worked.

## Five real causes (ranked by impact)

### 1. Joke JSON parser is rejecting valid Mistral output

`parseJokesResponse` (line 1683) strips ` ```json ` fences and runs `cleaned.match(/\[[\s\S]*\]/)`. That regex is greedy and works for clean output, but the raw samples in logs contain **smart quotes inside string values** (`don't`, `they're`, `*pun*-ished`) plus the array often gets truncated by the model's token cap, leaving an unterminated string → `JSON.parse` throws → `null` → retry.

This single bug is responsible for ~60–90s of wasted time per joke topic, and the "0 jokes" failures that trigger the bulk-generate retry loop. Fix:
- Try `JSON.parse` first; if it fails, run a tolerant recovery that:
  - finds the last complete `}` before the truncation,
  - closes the array,
  - parses again.
- Also accept `{ "jokes": [...] }` shapes.

Net win: ~1 attempt instead of 3–4 per joke topic.

### 2. Parallelism is artificially low

`PARALLEL_BATCH_SIZE = 2` with 1.5s stagger means a 10-topic job runs as 5 sequential batches. Mistral/Lovable AI happily handle 5–8 in flight. Bump to:
- `PARALLEL_BATCH_SIZE = 5` (6 for non‑joke, 4 for joke which is heavier),
- `INTER_TOPIC_DELAY = 400ms`,
- `INTER_BATCH_DELAY = 1500ms` (500ms for jokes).

For a 10-topic joke job this drops wall time from ~5×(25s+1s) = 130s to ~2×(25s+0.5s) = ~51s, before counting the parser fix.

### 3. Per-batch self-restart overhead

`MAX_EXECUTION_TIME = 50s` forces the function to exit after ~50s and re-invoke itself. Each restart pays:
- ~200ms cold boot (logs: `booted (time: 23ms)` + scheduling delay),
- a full duplicate-scan + editor/template re-fetch.

With faster batches this matters less, but we should also:
- Raise `MAX_EXECUTION_TIME` to ~120s (edge function hard limit is higher than 50s on Lovable Cloud — the 50s cap was an over-conservative guess),
- Skip the duplicate scan on continuation runs (already partially done — verify it doesn't re-run for the remainder).

### 4. Round 2 of jokes runs when it shouldn't

The early-exit at line 2486 is `allJokes.length >= 40`, but **round 1 was already capped at +52 in the working run**. Good. However when round 1 returns 0 (parser bug), we fall through to round 2 which is another ~25s. Once #1 is fixed this disappears, but tighten the guard: if round 1 returned 0, fail fast and let bulk-generate's retry handle it instead of paying for round 2.

### 5. Bulk-generate retry penalty

When generate-post returns 500, bulk-generate retries up to `MAX_RETRIES=2` more times with the same provider. For the joke parser failure that's 3× ~90s = 270s wasted on one topic. After fix #1 this is rare, but we should also:
- On joke "0 jokes" failures, retry **once** with a different temperature/seed instead of twice with the same prompt.

## Suggested change set (all in two files)

`supabase/functions/generate-post/index.ts`
- Rewrite `parseJokesResponse` with tolerant JSON recovery (truncation-safe).
- In joke loop (line 2445), break out of round 2 immediately if round 1 returned 0 — let the outer retry handle it.

`supabase/functions/bulk-generate/index.ts`
- `PARALLEL_BATCH_SIZE`: 2 → 5
- `INTER_TOPIC_DELAY`: 1500 → 400
- `INTER_BATCH_DELAY`: 4000 → 1500 (joke override: 1000 → 500)
- `MAX_EXECUTION_TIME`: 50000 → 120000
- `MAX_RETRIES` for joke template: 2 → 1

## Expected result

For your typical 10-topic joke bulk job:
- **Before**: ~6–10 minutes, frequent "0 jokes" failures.
- **After**: ~60–90 seconds, no parser failures.

For a 10-topic article job: ~3 min → ~50s.

## Out of scope

- Locked joke/article/listicle/recipe/info-list/fashion-news templates — prompts and HTML unchanged.
- OpenAI key rotation logic — unchanged.
- WordPress publishing path — unchanged.
- Bulk job UI — unchanged.

## Verification

1. Run a 10-topic joke bulk job → check logs: each topic should show "Joke round 1: +N (total N)" on attempt 1, no "unparseable" lines.
2. Run a 10-topic article job → wall clock < 90s in job history.
3. Confirm no duplicate WP posts are created (self-restart still respects the per-post claim).
4. Trigger a deliberately bad topic (empty string) → confirm it fails fast, doesn't block the rest of the batch.
