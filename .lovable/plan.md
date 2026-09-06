# Speed up the Z.ai (GLM) bulk run without losing quality

## What the last three posts actually show

From the run `a5fc1b7a…` (5 topics, GLM-5.3-Flash), each finished post took roughly **3 minutes**:

| Post | Finished at (UTC) | Gap | Words the model produced | Paid searches |
| --- | --- | --- | --- | --- |
| John Wick | 19:03:41 | — | ~17,800 output tokens | 9 |
| Keanu Reeves | 19:06:49 | 3m 08s | ~14,450 | 5 |
| Pamela Anderson | 19:09:38 | 2m 49s | ~12,800 | 4 |

The same five topics on the Mistral model finished in **under two minutes total** and produced only ~2,000–2,300 output tokens each.

So the posts are not longer — the model is generating **6–8x more hidden text**. That is GLM's internal "thinking". Per the Z.ai docs, GLM-5.3 and 5.3-Flash have thinking permanently on, and the reasoning depth defaults to the **deepest and slowest setting (`reasoning_effort: max`)**. Nothing in our code sets it, so every one of the ~6 model calls per post pays for deep reasoning — including trivial ones like "pull this name out of this text".

Second factor: the run currently does **one post at a time** for this provider (a safety change made while fixing the earlier timeouts), so nothing overlaps.

## The fix

1. **Match reasoning depth to the job.** Set the reasoning level explicitly per call type instead of leaving everything on the deepest setting:
   - Lightweight `low` for the mechanical calls — fact extraction, name resolution, net-worth extraction, product/search query building, "at a glance" data pulls. These are look-up-and-copy tasks; deep reasoning adds latency, not accuracy.
   - `high` for the writing calls (main article, intro, FAQ/section 2). Still strong reasoning, noticeably faster than `max`.
   - Keep `max` available as an automatic one-time retry if a writing call comes back short or fails our quality checks, so worst case we fall back to today's behaviour rather than shipping something weaker.
2. **Cap runaway output.** Give each call an explicit output ceiling sized to what that section needs, so a call can't spend minutes drifting.
3. **Bring back overlap.** Raise this provider from 1 post at a time to 2 in parallel, now that the streaming + keepalive fix is proven (all three posts completed cleanly). Sections within a post already run in parallel.
4. **Use Z.ai's context caching.** The docs describe automatic caching of repeated leading context. Keep the long shared instruction block byte-identical and first in every request so repeat posts hit the cache — faster first token and cheaper input. Also record the reported cached-token count so we can see it working.
5. **Verify on the same run.** Resume this job's remaining topics, then compare: time per post, output tokens per post, paid searches per post, and a read of the published posts to confirm the writing quality and structure are unchanged.

Expected result: roughly **50–65% faster per post**, plus 2x overlap — five posts in about 3–4 minutes instead of 15 — with the same article structure, same research depth, and the same paid-search spend.

## Quality safeguards

- No template, prompt text, layout or research step changes.
- Writing calls keep strong reasoning; only mechanical extraction calls drop to lightweight.
- Automatic escalation to deepest reasoning on any short/failed writing call.
- Side-by-side check of a new post against John Wick / Keanu Reeves / Pamela Anderson before calling it done.

## Technical notes

- `supabase/functions/generate-post/index.ts`: add a per-label reasoning map, and include `thinking: { type: 'enabled' }`, `reasoning_effort`, and `max_tokens` in every Z.ai request body (both the `generateWithAI` branch ~4086 and the second Z.ai branch ~4275, plus `factsJsonCall` helpers). `readZaiStream` also records `usage.prompt_tokens_details.cached_tokens`.
- `supabase/functions/bulk-generate/index.ts` (~2081): `job.ai_provider === 'zai' ? 2 : …`.
- Docs confirm: `reasoning_effort` accepts `low` / `high` / `max` (default `max`) on GLM-5.2+, `thinking.type` must stay `enabled` for 5.3 models, caching is implicit on repeated leading context.
- Deploy both functions, resume job `a5fc1b7a-a741-4407-ba1d-df62c4f99c43`, then report per-post timings and credits.
