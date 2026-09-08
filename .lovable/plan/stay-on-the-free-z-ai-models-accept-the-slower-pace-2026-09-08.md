# Stay on the free Z.ai models, accept the slower pace

Decision: free GLM-4.7-Flash stays the default for writing and fact extraction, free GLM-4.6V-Flash stays the photo checker, and the paid GLM-5.3-Flash is only ever a second-chance backup after the free model has already failed or been throttled. Article quality, prompts, templates and the Searlo research cascade do not change.

## What changes

1. **Pace the run to stay under the free limit instead of fighting it.** The current run pushes up to 6 articles at once, gets refused, backs off, and restarts itself (18 restarts in the test batch). Instead: start low, and only step up while the free tier is answering cleanly.
   - Concurrency ladder for Z.ai free models becomes 1 → 2 → 3 (ceiling 3, down from 6).
   - Any free-tier refusal steps the pace down immediately and holds it there for a cooling-off period rather than stepping straight back up.
   - A small steady gap between articles so a burst never trips the limit.

2. **Fewer wasted restarts.** Because the pace is lower, each worker finishes its batch inside the safe handoff window, so the run hands over cleanly instead of being killed and recovered. The watchdog stays as the safety net.

3. **Paid model stays a true last resort.** No change to when it fires: only after the free model has failed twice, come back short, or been throttled past its retries. The per-article paid-fallback count keeps being logged so we can see how often it happens.

4. **Photo checking unchanged in order** — free vision first, paid vision second, Lovable AI third — but the free vision call gets the same honoured backoff so it stops burning attempts during a throttle.

## What to expect

Roughly 110 seconds per article today; pacing should bring that down (less time lost to refusals and restarts) without going back to paid speed. It will still be slower than the paid model — that is the accepted trade for near-zero cost.

## Technical notes

- `supabase/functions/bulk-generate/index.ts`: Z.ai free-model concurrency ladder `[1, 2, 3]` with ceiling 3; on 429 step down and set a cooldown timestamp that blocks step-up until it passes; require three consecutive clean batches (not two) before stepping up; keep the inter-topic delay and raise it while cooling down.
- `supabase/functions/generate-post/index.ts`: apply the existing `Retry-After`/exponential-with-jitter wrapper to the free vision call as well as the text calls; leave the paid fallback ladder exactly as deployed.
- Bump `BUILD_TAG` / `BULK_BUILD_TAG` and redeploy both functions.
- Then resume job `988d5ba4-867f-477d-a12f-17dd1cad47aa` from index 1762 and report, after ~20 articles: seconds per article, restarts, paid fallbacks, Searlo credits, and photo hit rate.
