# Mistral + Searlo Cost Report (job 57ac0a3d) and Token Reduction Plan

## Part 1 — Measured report, last bulk generate

Job `57ac0a3d`, 3 Sep 2026 15:49 UTC, 11 posts, `mistral-large-2512`, research **on**, 0 failures.

| Metric | Total | Per post |
| --- | --- | --- |
| Mistral input (prompt) tokens | 179,172 | 16,289 |
| Mistral output (completion) tokens | 20,587 | 1,872 |
| Of input: cached (90% discounted) | 45,952 | 4,177 |
| Mistral calls | 60 | 5.5 |
| Searlo `/search/web` credits | 130 | 11.8 (range 4–22) |

Input is **89.7%** of all tokens.

### Where the input tokens come from (now measured per call site, not guessed)

| Call site | Input tokens | Share of input | Output | Calls |
| --- | --- | --- | --- | --- |
| article (main body) | 49,925 | 27.9% | 8,906 | 11 |
| intro | 40,169 | 22.4% | 2,149 | 11 |
| section2 (FAQ) | 38,992 | 21.8% | 8,130 | 11 |
| searlo-data extraction | 18,637 | 10.4% | 47 | 8 |
| bio-extract | 17,128 | 9.6% | 719 | 7 |
| networth-extract | 10,471 | 5.8% | 252 | 4 |
| body-mine | 2,028 | 1.1% | 59 | 2 |
| bio-refine | 1,582 | 0.9% | 283 | 4 |
| bio-alias | 240 | 0.1% | 42 | 2 |

**Root cause of the input bulk:** the research block is **prepended to three separate prompts** (article, intro, section2) — the same research text is paid for three times, and because it is placed *before* the fixed template text, Mistral's prefix cache mostly misses (only 26% of input was cached). Confirmed at `generate-post/index.ts` lines 5711, 5750, 5774.

Searlo: famous subjects stop early (Jackie Chan and Tom Cruise = 4 each), obscure ones burn the whole cascade (DC Curry 16, Annie Monroe 15, Mamoudou Athie 15, Pepi Sonuga 14).

## Part 2 — Mistral batch pricing

Batch is exactly 50% off but it is an **asynchronous** API: upload a `.jsonl`, create a batch job, poll, download results. It is not a flag on a chat call, and results take minutes to hours. Today's per-post calls are sequential and dependent (Searlo → bio → article), so nothing inside one post can be batched.

The only way to get batch pricing on a bulk run is a three-phase run:

```text
Phase A (per topic, live)    Searlo cascade, Wikidata, images, bio facts
Phase B (all topics, batch)  one .jsonl of the article + intro + section2 prompts -> /v1/batch/jobs (50% off)
Phase C (poll + assemble)    download, build HTML, save posts, publish/schedule
```

This is why batch stays an **opt-in switch per run**, not the default: turning it on makes that run asynchronous.

## Part 3 — Steps, in the order to implement them

**Step 1 — Stop paying for research three times (biggest single win, no quality change).**
Send the research block once as a shared system message and put it *after* the stable template text so the fixed prefix is cacheable; the three calls reference the same research content instead of each re-sending it. Expected: 35–45% cut in total input tokens on its own.

**Step 2 — Make the cache actually hit.**
Order every prompt as `[long stable system prompt] → [subject-specific facts] → [research]`, byte-identical across posts. Today 26% of input is cached; target 60%+, which at 90% off is a further ~30% effective cost cut with zero prompt-content change.

**Step 3 — Trim the extraction blobs.**
`searlo-data`, `bio-extract` and `body-mine` ship 12,000-char snippet blobs (`index.ts` 7867, 8682) and the full 10-field spec even when 2 fields are missing. Dedupe near-identical snippets, drop snippets containing none of the missing-field keywords, cap at ~4,000 chars, and build the field spec from the still-missing list only. Skip `bio-refine` when nothing needs refining and `body-mine` for fields a body text never contains (height, exact DOB).

**Step 4 — Cut Searlo credits.**
Stop the cascade the moment Wikipedia/Wikidata have filled the required fields, cache repeated queries per run, and cap the per-post cascade (e.g. 10 credits) with the free sources tried first. Targets 11.8 → ~7 credits/post; long-tail subjects benefit most.

**Step 5 — Output tokens.**
Output is only 10% of spend. Leave the article and FAQ lengths alone. The one safe trim: `intro` spends 3,650 input tokens to produce ~195 output tokens — it is the worst input/output ratio in the run and is fixed by Steps 1–2, not by shortening the copy.

**Step 6 — Batch toggle in Bulk Generate (opt-in).**
Switch in `BulkGenerator.tsx` — "Use Mistral batch pricing (50% cheaper, slower)", off by default, helper text saying results arrive in one wave and may take minutes to hours. Flag stored on the job row so worker and progress UI agree. Backend: a `mistral_batch_jobs` table, `.jsonl` upload, `POST /v1/batch/jobs`, and a polling continuation in `bulk-generate` respecting the existing bounded-work, single-flight, idempotent-progress and pause guards. Progress line becomes "waiting on Mistral batch job (n/N returned)".

**Step 7 — Verify.** Re-run the same 11 topics after each of Steps 1–4 and publish a before/after table (input, output, cached, Searlo credits, USD) against this report as the baseline.

## Expected outcome

Steps 1–4 combined: input tokens roughly **16.3k → 6–7k per post**, Searlo **11.8 → ~7 credits per post**, with batch mode (Step 6) halving what remains on runs where the delay is acceptable.

## Locked behaviour that does not change

Template prompts, output structure, the six-heading Net Worth layout, the bio cascade order (Wikipedia → IMDb → FamousBirthdays → Bing/DDG/Yahoo → Searlo last), and the hot-link image strategy.
