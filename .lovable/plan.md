# Fix slow / stuck bulk generation jobs

## Goal
Stop `bulk-generate` from stalling on flaky Mistral calls and runtime `early_drop` shutdowns. Each topic should either succeed quickly or fail cleanly — never freeze the whole batch.

## Changes

### `supabase/functions/generate-post/index.ts`
1. **Per-call AI timeout (45s)** — wrap every `generateWithAI` fetch in an `AbortController`. On abort, throw a typed `AI_TIMEOUT` error so callers can handle it.
2. **Fail-fast on Mistral 5xx / `unreachable_backend`** — at most 1 internal retry (currently consumes the full request budget). After that, surface the error to `bulk-generate`.
3. **Cap Info List top-up work**:
   - Skip top-ups entirely if first-pass count ≥ `ceil(listItemCount * 0.6)`.
   - Allow at most **1** top-up round (was 2).
   - Skip top-ups if elapsed request time > 90s (soft budget).

### `supabase/functions/bulk-generate/index.ts`
4. **Per-topic hard timeout (120s)** on the `generate-post` invoke. On timeout, mark topic failed and continue the batch.
5. **Reduce `PARALLEL_BATCH_SIZE` 5 → 3** with small jittered delay between batches, so one stalled Mistral call doesn't take 4 siblings down with it.
6. **Tighter stuck-job recovery** — reclaim/resume any job whose `updated_at` hasn't advanced in **3 minutes** (currently longer).

## Out of scope (locked / unchanged)
- Info List template HTML, CSS, prompts
- All other templates (Listicle, Recipe, Article, Joke, Fashion News)
- Bio cascade order, Searlo position, featured-image hot-link flow
- AI provider list / `posts.ai_provider` constraint

## Verification
- Re-run the affected job (or a 10-topic clone). Confirm in `bulk-generate` logs:
  - No `504 IDLE_TIMEOUT` from `generate-post`
  - No `early_drop` mid-batch
  - Failing topics get marked `failed` and the batch continues
  - At least one Info List post still ships with 10 items (top-up cap didn't regress the earlier fix)
