# Mistral + Searlo Cost Report, Batch Pricing, and Input-Token Reduction

## Part 1 — Report for the last bulk generate (measured now)

Job `3ac53a2f` — 3 Sep 2026 11:20 UTC, 11 posts, model `ministral-3b-latest`, research off.

| Metric | Total | Per post (avg) |
| --- | --- | --- |
| Mistral input (prompt) tokens | 172,887 | 15,717 |
| Mistral output (completion) tokens | 18,458 | 1,678 |
| Cached input tokens (already discounted) | 96,208 | 8,746 |
| Mistral API calls | 49 | 4.5 |
| Searlo `/search/web` credits | 118 | 10.7 |

Input tokens are **90.4%** of all tokens. Highest-input posts: Rihanna 21,184, Shakira 20,956, DC Curry 19,770. Searlo range: 4 (Tom Cruise, Jackie Chan) to 22 (Laurent & Larry Bourgeois) — obscure subjects burn the cascade, famous ones stop early.

Per-call-site attribution is **not** currently recorded — the job row only stores a single rolled-up total, so the breakdown below is derived from reading the call sites in `generate-post`, not from measured data. Confirming it precisely is step 1 of the work.

Known input-heavy call sites in `supabase/functions/generate-post/index.ts`:
- Bio extraction pass over accumulated Searlo snippets — a blob capped at 12,000 chars (~3,000 tokens) plus a very long system prompt.
- Bio refine pass — second full call with another long system/user prompt.
- Main article generation — the full 6-heading template prompt plus research context.
- Body-mining fallback — another 12,000-char blob when glance fields are still empty.
- Glance/net-worth helper calls.

## Part 2 — Mistral Batch pricing (50% off)

Batch is real and is exactly half price, but it is an **asynchronous** API: upload a `.jsonl` of requests, create a batch job, poll until done, download results. It is not a flag on a normal chat call, and results can take minutes to hours.

Today's pipeline cannot use it as-is: each post's calls are sequential and dependent (Searlo → bio extract → refine → article → glance), so there is nothing to batch inside a single post.

The way to get batch pricing is a two-phase bulk run:

```text
Phase A (per topic, live)   research: Searlo cascade, Wikidata, images, bio facts
Phase B (all topics, batch) one .jsonl with the 11 article prompts -> /v1/batch/jobs (50% off)
Phase C (poll + assemble)   download results, build HTML, save posts, publish/schedule
```

Bio extract/refine can join the same batch file as a second batch round, or stay live (they are cheap relative to the article calls).

Trade-off: bulk generation becomes asynchronous — posts appear when the batch job returns, not one-by-one. Scheduling and the live activity line keep working; the "processing X of 11" line becomes "waiting on batch job".

## Part 3 — Reducing input tokens (biggest lever, no quality loss)

Ordered by savings:

1. **Trim the snippet blobs.** 12,000 chars each for bio extraction and body mining. Dedupe near-identical snippets, drop snippets that contain none of the needed field keywords, and cap at ~4,000 chars. Expected 50-65% cut on those two calls.
2. **Send only missing fields' instructions.** Both bio prompts ship the full 10-field spec every time even when only 2 fields are missing. Build the spec from `stillMissingBio` only.
3. **Skip the refine call when nothing needs refining.** Currently it runs whenever extraction ran.
4. **Skip body mining when the missing fields are ones the body never contains** (height, exact DOB).
5. **Maximise the 90% cached-input discount.** Put the long, identical system prompts first and byte-identical across posts so Mistral prefix-caching hits. Today 96k of 173k input tokens are cached; the target is most of the system-prompt mass.
6. **Cap Searlo harder for famous subjects** — stop the cascade as soon as Wikipedia/Wikidata fill the required fields (already partly done; tighten the stop condition).

Locked behaviour that stays untouched: template prompts, output structure, the 6-heading Net Worth layout, the bio cascade order, and the image strategy.

## Implementation steps

1. Add per-call-site token instrumentation: a `token_usage` jsonb on `posts` (or a small `ai_call_log` table) keyed by call label (`bio-extract`, `bio-refine`, `article`, `glance`, `body-mine`), written by the existing usage handler in `generate-post`. Run one 3-topic bulk job to produce the real breakdown.
2. Apply reductions 1-5 above in `generate-post` (prompt assembly only, no change to model instructions or output shape).
3. Add a Mistral Batch path: a `mistral_batch_jobs` table, `.jsonl` upload + `POST /v1/batch/jobs`, and a polling continuation in `bulk-generate`, with a per-run toggle "Use Mistral batch pricing (slower, 50% cheaper)" so live runs stay available.
4. Re-run an 11-topic job and publish a before/after table (input tokens, output tokens, Searlo credits, USD).

## Questions before building

- Is the batch delay acceptable for bulk runs (posts land in one wave, possibly hours later), or should batch be opt-in per run only?
- Should instrumentation land first as its own step so the reductions can be measured, or do you want everything in one pass?
