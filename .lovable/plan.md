## Problem

I just confirmed: searching `generate-post` edge logs for "Research:" returns **zero matches**, across all recent runs (Pepi Sonuga, Mamoudou Athie, etc.). The helper is in the repo at `supabase/functions/generate-post/index.ts` lines 3780–3893 and called at lines 4014–4030, but it isn't executing in production. Every branch of the helper logs at least one "Research:" line (even the `SEARLO_API_KEY not set` early return), so total absence means the deployed function does not run this code path.

Two likely causes:
1. The last deploy of `generate-post` predates the edit (edge function auto-deploy may have silently failed, or the file was edited but never deployed).
2. The article template branch is exiting before reaching line 4014 for these specific topics (unlikely given "Article generation complete!" appears in logs, but worth ruling out).

## Plan

1. Add an unconditional `console.log('Research: handler reached for topic=', topic)` at line ~4015, **before** the existing block, so the next run tells us definitively whether the article branch reaches the research code at all.
2. Redeploy `generate-post` (touch + save forces a redeploy).
3. Ask you to regenerate Pepi Sonuga from Bulk Generate (one topic, Mistral Small 3B, same as before).
4. Pull fresh logs and look for, in order:
   - `Research: handler reached for topic=Pepi Sonuga` — confirms branch is hit.
   - `Research: N unique URLs to scrape for "Pepi Sonuga"` — confirms Searlo returned results.
   - `Research: scraped Xch <url> (Yms)` — per-page scrape outcomes.
   - `Research: injected K pages, Tch total` — confirms block was prepended to the prompt.
5. Based on what's missing, apply the targeted fix:
   - **No "handler reached" line** → deploy issue or wrong branch. Inspect the surrounding code to find why the article branch skips past it.
   - **0 URLs** → Searlo returning irrelevant results for `"Pepi Sonuga" net worth biography career`. Add a third query (`"Pepi Sonuga" Nigerian actress Famous in Love`) and loosen the skip-host filter.
   - **URLs but 0 pages scraped** → most sites blocked the `ResearchBot/1.0` UA or returned <200 chars after strip. Use a real-browser UA, lower the 200ch floor to 80ch, and accept text from `<main>`/`<article>` only.
   - **Pages injected but content still wrong** → Mistral Small 3B is ignoring the block when it sits *above* its instructions. Move the `RESEARCH SOURCES` block to *after* the user prompt as a "GROUND TRUTH — use these facts" footer.

## Files

- `supabase/functions/generate-post/index.ts` — add the one diagnostic log line. No other changes until we see the next run's logs.

## Out of scope

- Changing the AI model, prompt, or template.
- Backfilling existing posts (you'll re-run Pepi once to test).
