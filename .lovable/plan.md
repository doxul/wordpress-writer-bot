# Three free tries per article, and measure what the free tier actually allows

Two changes, both about the free Z.ai tier. Article quality, prompts, templates and the Searlo research cascade stay exactly as they are.

## 1. Three genuine free attempts before paying

Today a writing call gets one free try, then one deeper free retry, then it goes paid. That means a brief burst of "temporarily overloaded" can push an article onto the paid model too easily.

New behaviour for every writing / fact call on a free model:

- Attempt 1: free model at its normal reasoning level.
- Attempt 2: free model again at the deepest reasoning level, after a wait that honours whatever cool-off the service asks for.
- Attempt 3: free model once more after a longer wait (a few seconds, growing, with a little randomness so parallel articles don't all retry at the same instant).
- Only if all three come back refused, failed, or too short does the paid model run — same as now, and every paid use keeps being counted per article.

The same three-strikes rule applies to the photo check: free vision three times, then paid vision, then the Lovable fallback.

Note this makes a badly throttled article slower before it gives up, which is the trade being asked for: fewer paid calls, more patience.

## 2. Find the real free concurrency instead of guessing

Z.ai publishes no free-tier limit, so the run currently guesses with a 1 → 2 → 3 ladder and reacts after being refused. Instead, the run will measure it:

- At the start of a run (and again after any long pause), a short calibration: send a small handful of cheap probe calls at 1 at a time, then 2, then 3, then 4, and see at which level refusals start.
- The highest level that answered cleanly becomes the run's working parallelism; the level that failed becomes a hard ceiling for that run.
- Every ~30 minutes the run re-tests one step up. If it's still refused, it stays put; if it's clean, it moves up. Refusals during normal work still step it down immediately with a cooling-off hold, as now.
- The measured number is written into the run's progress line and the job history, so you can see "free tier allows 2 at a time" rather than inferring it.

If calibration itself is fully throttled (everything refused even at 1), the run starts at 1 and simply paces, exactly as it does today.

## What you'll see

The progress panel shows the measured free-tier allowance and how many articles are in flight, plus the running count of paid top-ups. Expect fewer paid fallbacks and a steadier pace, with the run finding whatever speed the free service genuinely permits rather than repeatedly overshooting.

## Technical notes

- `supabase/functions/generate-post/index.ts`: `zaiFetchWithRetry` keeps its own transport retries; the escalation ladder in the Z.ai branch of the writer becomes three free passes (`tuned` → `max` → `max` after backoff) before `runPaid`. Same three-pass shape in the facts path (`attempt(primary)` chain) and in the vision path around `ZAI_VISION_MODEL` before `ZAI_VISION_FALLBACK`. Paid-fallback counters unchanged.
- `supabase/functions/bulk-generate/index.ts`: replace the fixed `CONCURRENCY_LADDER = [1,2,3]` for free Z.ai with a calibrated ceiling — a probe routine run before the first batch that returns `maxCleanConcurrency`, stored on the job row (new nullable integer column, e.g. `free_concurrency`, plus a `free_concurrency_checked_at` timestamp) so resumed workers reuse it instead of re-probing every 150-second handoff. Ladder becomes `[1..measured]`, ceiling `measured`; existing 429 step-down, `COOLDOWN_MS`, and `CLEAN_BATCHES_TO_STEP_UP` logic stays. Re-probe when `free_concurrency_checked_at` is older than 30 minutes.
- Report the measured value through the existing `current_activity` / progress payload and into the job history row.
- Bump `BUILD_TAG` and `BULK_BUILD_TAG`; redeploy both functions.
- Verify by resuming the paused job at its current index and reporting, after ~20 articles: measured free concurrency, paid fallbacks per article, seconds per article, restarts, and Searlo credits per article.
