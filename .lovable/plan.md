# Cut the cost of a bulk run

Three savings, all verified against the run that finished at 19:36 UTC (5 posts, 32 search credits, 3 Mistral Large calls, 42,204 input tokens with only 256 cached).

## 1. Cut paid search credits (target: 6.4 → ~3 per post)

The run's logs show three kinds of waste:

- **The same social-profile search runs twice.** For Keanu Reeves, call #4 searched `Keanu Reeves (site:instagram.com OR tiktok OR youtube OR x OR twitter OR facebook)` and then call #5 searched `"Keanu Reeves" site:instagram.com OR facebook.com OR ...` — near-identical, 2 credits for one answer. Fix: make the second step reuse the first result from the query cache instead of issuing its own search, and treat both wordings as the same cache key.
- **Paid search used to find a page we can fetch directly.** Calls like `"Kenny Mccormick" site:imdb.com/name` and `"Kenny Mccormick" site:famousbirthdays.com` spend a credit just to locate a URL. Fix: hit those two sites' own free lookup/search endpoints first, and only fall back to paid search when the direct fetch returns nothing.
- **A wasted retry on a failed call.** John Wick's family search returned 503 and the credit was still consumed. Fix: on 5xx, re-run the query once after the existing throttle gap rather than dropping the field (and log whether the retry landed).

Also lower the bio cascade's share (`SEARLO_MAX_CALLS`) from 6 to 4 now that the free sources fill most fields, keeping the global per-post budget at 12 as the hard ceiling. Nothing about which facts we collect changes — only how we find them.

## 2. Stop using Mistral Large

Fact-check helper calls still default to `mistral-large-2512`, which is why 3 Mistral calls appeared in a Z.ai run. Fix: when the job's provider is Z.ai, the helper/facts model follows the same provider (glm-5.3-flash) with low reasoning effort, and the one-time safety retry escalates within Z.ai instead of crossing over to Mistral. Mistral stays available for jobs the user explicitly runs on Mistral.

## 3. Make input tokens cache

Only 256 of 42,204 input tokens were served from cache. Cause: Z.ai requests are assembled with the per-post research and topic text mixed into the shared instruction block, so no two requests share a byte-identical prefix. Fix: split every Z.ai message list into a fixed instruction preamble (identical for every post and every call of that type, sent first) followed by the per-post material, mirroring the existing Mistral/DeepSeek cache-preamble helpers. Then log cached-token share per post so we can see it working.

## Verification

Re-run the same 5 topics on Z.ai and compare against this run's baseline:
- credits per post (baseline 6.4), expecting ~3
- Mistral calls, expecting 0
- cached input share (baseline 0.6%), expecting a clear majority on the writing calls
- per-post time (baseline ~48 s) must not get worse
- read all 5 posts: At a Glance rows, profile links, and article body must be as complete as they are now

## Technical notes

Files: `supabase/functions/generate-post/index.ts` (search cascade around lines 9424–9500 and 11100–11130, `SEARLO_MAX_CALLS`, `searloQueryCache` key normalisation, `factsJsonCall` / `FACTS_MODEL_FALLBACK` at 3451–3730, Z.ai branches at 4138/4352 plus a new `withZaiCachePreamble` alongside `withMistralCachePreamble`). Bump `BUILD_TAG` and redeploy `generate-post`. No template layout or prompt-wording changes.
