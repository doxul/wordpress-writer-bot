# Batch Processing Mode for Bulk Generate (Mistral 50% pricing)

## What you get

A switch at the top of the Bulk Generate tab: **"Batch mode (50% cheaper, slower)"** — off by default. When it is on, that run collects all the writing work for every topic, sends it to Mistral's discounted batch service in one go, waits for it to come back, then builds and schedules the posts in WordPress exactly as it does today.

Nothing about the article text, the At A Glance box, the images, the paragraph spacing or the WordPress layout changes. The same prompts and the same page-building code are used — only the delivery route for the writing step changes, and it is billed at half price.

The trade-off, stated in helper text under the switch: posts do not appear one by one. Mistral returns batch results anywhere from a few minutes up to 24 hours, so the run finishes in one wave. Since you schedule posts for later publication, this fits.

## How the run works in batch mode

```text
Phase A  per topic, live      research, family facts, net worth, featured image
                              -> the three writing prompts are saved, not sent
Phase B  once per run, batch   all prompts from all topics -> one Mistral batch job (50% off)
Phase C  polling              a light check every few minutes until results are ready
Phase D  per topic, live      same HTML builder, same spacing rules, save post,
                              create the scheduled WordPress post
```

Live mode (switch off) keeps today's exact behaviour, untouched.

## Progress display

The existing single activity line keeps working, with batch-aware wording:

- "Researching 14 of 40 — Tom Cruise"
- "Waiting on Mistral batch job (0 of 120 returned)"
- "Building and scheduling 9 of 40"

Totals, skipped and failed counts keep updating in real time as they do now.

## Technical detail

**Mistral batch API** (`api.mistral.ai`): upload a `.jsonl` of chat requests to `POST /v1/files` with `purpose=batch`, create the job with `POST /v1/batch/jobs` (`endpoint: /v1/chat/completions`, `timeout_hours: 24`), poll `GET /v1/batch/jobs/{id}`, then download the output file and match results by `custom_id`. Batch is priced at 50% of the live rate. It is a separate asynchronous API, not a flag on a chat call — this is why the phased run is required.

**`generate-post`** gains an optional `mode` parameter, defaulting to today's behaviour:
- `mode: 'prepare'` — runs everything except the three writer calls (`article`, `intro`, `section2`), and returns the exact prompt payloads plus a serialised research/bio/image context blob. No prompt text is rewritten; the payloads are the same objects the live path passes to Mistral.
- `mode: 'assemble'` — takes that context blob plus the three returned texts and runs the unchanged remainder: paragraph splitting, At A Glance, heading assembly, HTML output.
- Absent (`live`) — current single-call path, unchanged.

The three writer call sites (`index.ts` ~5711/5750/5774) are wrapped by one helper that either calls Mistral now or records the payload for the batch file. All other Mistral calls (bio extraction, net worth, refine) stay live — they are dependent, cheap, and needed during research.

**New table `mistral_batch_jobs`**: `id`, `bulk_job_id`, `mistral_file_id`, `mistral_batch_id`, `status`, `request_count`, `returned_count`, `results` (jsonb, keyed by `custom_id`), `error`, timestamps. Full grants for `authenticated` and `service_role`, RLS matching the existing project tables.

**`bulk_generation_jobs`** gains `use_batch` (boolean, default false), `batch_phase` (`research` / `submitted` / `assembling` / null) and `prepared_contexts` (jsonb, per topic) so the worker and the UI agree on the mode after any restart.

**`bulk-generate`** gets three bounded steps inside its existing loop structure, reusing the current single-flight claim, `completed_posts` idempotency, self-continue and pause guards:
1. Research step — same batch-of-3 stagger, stores each topic's prepared context; unchanged duplicate-skip logic.
2. Submit step — writes the `.jsonl`, uploads, creates the batch job, records ids, sets phase `submitted`.
3. Poll/assemble step — on each self-continue, checks the batch job; while running it exits immediately (cheap, no AI spend); when complete it assembles and schedules a bounded number of posts per invocation, marking each in `completed_posts` so a re-run never redoes one.

A `402`/`403` from Mistral pauses the job and surfaces the error; `429`/`5xx` back off. Polling cadence is a few minutes, and the job unschedules itself once assembled.

**`BulkGenerator.tsx`**: one `Switch` bound to `use_batch` on job creation, disabled while a job is running, plus the helper text and the batch-aware activity line. No other UI change.

**Cost reporting**: the existing per-call token breakdown records the three writer calls with a `batch: true` flag so the cost report can show the discounted half-rate separately from live calls.

## Verification (first live test)

Straight after building it: run the current 13 CineNetWorth topics as one bulk job with the batch switch **on**, publishing directly to WordPress rather than scheduling. Then confirm and report back:

- Mistral's own batch job record shows the run went through the batch route (job id, request count, completed count) — proof the discounted rate applied, not the live rate.
- The three writer calls are logged at the half rate in the cost breakdown, with a token and USD comparison against the last live 11-topic run.
- All 13 posts published on WordPress with the correct layout: featured image, At A Glance box, six headings, 2–3 sentence paragraphs with 1em spacing, no orphan lines.
- Zero failures; any topic that fails is reported with its reason.

