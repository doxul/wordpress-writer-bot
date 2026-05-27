## What the logs prove

From your last regenerate (Pepi Sonuga):

- Bio cascade finished correctly at 03:56:55 — all socials, age, birthplace etc. populated. **Bio path = working.**
- Three `Research: 28s budget exceeded` lines fired at 03:57:06–08. **Research path = timing out at the hard cap.**
- `Research: handler reached for topic=…` (a log we added 2 rounds ago, **at line 4041, the FIRST statement in the same block that contains the 28s timeout**) does **not appear anywhere** in the logs.
- `Research: query "…" → N citations`, `Research: N unique URLs…`, `Research: scraped …` — also **none appear**.

Two statements inside the same `{ … }` block. The timeout one fires; the synchronous one above it does not. That is only possible if **the deployed bundle is older than the source file in the repo** — every `deploy_edge_functions` "success" the last 3 rounds has not actually shipped the new code.

So the Searlo parser fix I just pushed is also probably not live yet.

## Goal

Stop debugging code paths until we prove which bundle is actually running. Then ship the parser fix for real.

## Plan

1. **Add a build-version banner** at the top of `supabase/functions/generate-post/index.ts` — `console.log('generate-post BUILD=' + 'v2026-05-27-searlo-organic-fix')`. This logs once at module load (cold start) or first invocation, before any branching.

2. **Add a hard 8s timeout inside `searloWebSearch`** (lines 3719–3744). Right now the `fetch` has no `AbortController`, so if any single Searlo call hangs, the whole research blocks for the full 28s budget. Even though my direct probe was fast, defense-in-depth makes the timeout meaningful.

3. **Deploy `generate-post`.**

4. **Regenerate one topic** (you do this — Pepi Sonuga again, same settings).

5. **Pull logs.** Two outcomes:
   - **Banner `BUILD=v2026-05-27-searlo-organic-fix` appears** → deploy is current. The `handler reached` log will now also appear, the `query → N citations` lines will show real numbers, and the parser fix should make research succeed. If it still fails, we have concrete log lines that point at the exact failure (host filter eating everything, scraper hanging, etc.).
   - **Banner does NOT appear** → the deploy tool is reporting success but the runtime is serving a stale bundle. That's a platform-level issue, not a code issue — we surface it to you with proof (banner string + timestamp + deploy "success" response) so it can be escalated. No more code changes until that's resolved.

## Files

- `supabase/functions/generate-post/index.ts` — add banner near module top (~line 1–50 area, after imports). Add `AbortController` + 8s timeout inside `searloWebSearch`. No other changes.

## Out of scope

- No template/prompt changes.
- No new fallback to Perplexity yet — only justified once we confirm research is even running.
- No retry logic — adds complexity that hides the underlying problem.
