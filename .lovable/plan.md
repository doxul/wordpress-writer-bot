## Goal

Capture and display real AI token usage (input + output) per bulk job so we can see exact spend instead of estimating from the Mistral dashboard.

## Changes

### 1. Database — add usage columns
Add to `bulk_generation_jobs`:
- `prompt_tokens` bigint default 0
- `completion_tokens` bigint default 0
- `total_tokens` bigint default 0
- `ai_calls_count` int default 0

Add to `posts`:
- `prompt_tokens` int
- `completion_tokens` int

### 2. `generate-post/index.ts` — capture usage
- In every provider branch (Mistral, DeepSeek, Claude, OpenAI, Gemini, Perplexity) of `generateWithAI`, read `usage.prompt_tokens` and `usage.completion_tokens` (Claude uses `input_tokens`/`output_tokens`; Gemini uses `usageMetadata.promptTokenCount`/`candidatesTokenCount`) and accumulate them into a per-request running total.
- Return `{ content, promptTokens, completionTokens, calls }` from `generatePost` alongside the existing payload.

### 3. `bulk-generate/index.ts` — accumulate per job
- After each successful post, atomically increment the four new job columns by the values returned from `generate-post`.
- Pass per-post tokens through when inserting into `posts`.

### 4. UI — `BulkJobHistory.tsx`
- Add the new fields to `JobSummary` and to the `bulk_generation_jobs_summary` view.
- Add a small "Tokens" cell next to "Results": `1.2M in · 480K out` with a tooltip showing exact numbers + estimated cost. Cost is computed client-side from a tiny per-model price table (Mistral, DeepSeek, Claude, OpenAI, Gemini); editable in one place.

### 5. Cost helper
New `src/lib/costEstimator.ts` exporting `estimateCost(model, promptTokens, completionTokens)` with current per-1M prices for the models we actually use. Used only for display.

## What stays untouched
- All templates, prompts, layouts, listicle batching, retry/auto-pause logic, scheduling, Amazon/YouTube/image pipelines.
- Existing jobs: new columns default to 0; historical rows stay 0 (we can't reconstruct them — Mistral dashboard remains the source of truth for past jobs).

## Verification

1. Run a small bulk job (5 posts).
2. Confirm `bulk_generation_jobs.prompt_tokens` / `completion_tokens` are non-zero and roughly match Mistral dashboard for the same window.
3. Confirm `posts.prompt_tokens` is populated per row.
4. Confirm `BulkJobHistory` shows the new Tokens cell with sensible numbers and tooltip cost.
