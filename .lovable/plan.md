## Goal

Make rate-limit retries more resilient: more attempts and a longer cooldown when the AI Gateway returns 429 / "Rate limits exceeded".

## Changes

File: `supabase/functions/bulk-generate/index.ts`

1. **Constants (lines 19–28)**
   - Keep `MAX_RETRIES = 2` (non-rate-limit errors: 3 attempts total — unchanged).
   - Add `RATE_LIMIT_MAX_RETRIES = 5` (rate-limit errors get up to 6 attempts total).
   - Change `RATE_LIMIT_RETRY_DELAY` from `15000` → `45000` (45 s cooldown between rate-limit retries).

2. **Per-topic retry loop (lines 552–632)**
   - Replace the fixed `for (attempt = 0; attempt <= MAX_RETRIES; attempt++)` bound with a dynamic cap: use `RATE_LIMIT_MAX_RETRIES` when the most recent failure was a rate-limit error, otherwise `MAX_RETRIES`.
   - Pseudocode:
     ```
     let attempt = 0;
     while (true) {
       const cap = isRateLimitError(lastError?.message) ? RATE_LIMIT_MAX_RETRIES : MAX_RETRIES;
       if (attempt > cap) break;
       if (attempt > 0) { wait waitMs (45s if rate-limit, else 3s); log }
       try { ...generate... break on success }
       catch (e) { lastError = e; attempt++; }
     }
     ```
   - Update the "all attempts failed" log to print the actual cap used (`cap + 1` total attempts).

## Out of scope (unchanged)

- `RATE_LIMIT_COOLDOWN` (60 s big pause after 5 consecutive failures across topics) — left as is.
- `INTER_TOPIC_DELAY`, `INTER_BATCH_DELAY`, `PARALLEL_BATCH_SIZE`.
- WordPress publish retries, media upload retries, template/job-fetch retries.
- All template content, prompts, listicle/recipe/joke logic.

## Effect

A topic that hits rate limits will now be retried up to 5 times with 45 s waits between attempts (~3.75 min total wait budget per topic) before being marked failed, instead of 2 retries × 15 s.

## Verification

- Deploy `bulk-generate`.
- Run a bulk job large enough to trigger throttling and confirm in edge logs:
  - `Retrying topic "..." (attempt N/6) after 45s rate-limit cooldown` lines appear.
  - Non-rate-limit failures still cap at 3 attempts with 3 s waits.
