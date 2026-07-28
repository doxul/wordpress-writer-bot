## Last bulk generation snapshot (job `97ea16e4…`)

- 11 posts, 49 Mistral AI calls total (~4.5 calls/post), model `mistral-large-2512`
- Mistral tokens: **168,463 prompt + 20,876 completion = 189,339 total**
  - ≈ **15,315 prompt tokens / post** vs only ~1,900 completion — an 8:1 ratio, meaning most spend is on repeated context, not generated text
- Searlo: **134 credits over 11 posts = 12.18/post** (already down from 15.27 pre-optimization)

## Are we using Mistral prompt caching today?

Partly. `generate-post` already wraps every Mistral call in `withMistralCachePreamble` (adds a stable `DEEPSEEK_CACHE_PREAMBLE` + template preamble as the first system messages) and reads `prompt_tokens_details.cached_tokens` in `logMistralCache`. Two problems:

1. Recent edge-function logs don't contain any `Mistral cache [...]` lines (log retention window has rotated past the last big run), so we cannot confirm the hit rate is non-zero. It needs verification on the next run.
2. Mistral's automatic prefix cache requires a byte-identical prefix ≥ ~1k tokens across sibling calls **within a short TTL** (~5 min per Mistral docs). Two things in the current code weaken this:
   - The system preamble is followed by a user message that begins with the topic/subject (highly variable), which is fine — but several call sites prepend per-call context (research snippets, extracted bio) into the *same first system block* or splice ad-hoc system messages before the user turn, breaking the shared prefix.
   - `currentTemplateType` is set per-post, so the second preamble block differs across template types within a bulk job that mixes templates. Same-template runs are fine; mixed-template runs get 0% cache hits.

## Goal

Cut Mistral prompt tokens and Searlo credits per post without touching any locked template layout, prompt text, image pipeline, or provider selection logic. All changes are behavioral optimizations inside `supabase/functions/generate-post/index.ts` (+ light logging surfaced from `bulk-generate`).

---

## Part A — Mistral prompt-token reduction

### A1. Confirm and harden prefix caching

1. Add a **job-level cache summary**: aggregate `hit` / `miss` from every `logMistralCache` call in the request and, at the end of `generate-post`, log one line `Mistral cache summary: hit=X miss=Y (Z%) calls=N model=…`. Bubble that number back to `bulk-generate` (already receives `promptTokens`/`completionTokens` in the response payload — add `cachedPromptTokens`) and persist it as a new nullable column `cached_prompt_tokens` on `bulk_generation_jobs` and `posts` so we can measure the effect of every future change without waiting on log retention.
2. Enforce a **stable prefix invariant**: `withMistralCachePreamble` becomes the *only* place system messages are injected. Audit the ~5 call sites that currently prepend per-call context and move that context into the trailing user message. Concretely:
   - Move research snippets, bio JSON, and "here is what we know" blobs from `role: "system"` to the last `role: "user"` turn (they are dynamic and were breaking the cache prefix).
   - Keep `DEEPSEEK_CACHE_PREAMBLE` + optional template preamble as the only two system blocks.
3. **Freeze template preamble across a bulk job**: when a job uses only one template (the common case), the preamble is already stable. For mixed-template jobs, split calls per template so intra-template calls still hit the cache; nothing else changes.

Expected: with a properly stable prefix, `mistral-large-2512` bills the preamble (~4–6k tokens per call in this project) at the cached rate (~½ the input price on Mistral). At 4–5 calls/post that's a real 30–40% input-token cost reduction with zero quality change.

### A2. Shrink the *dynamic* portion of each call

The remaining ~9–10k prompt tokens/post are dynamic. Safe reductions:

1. **Deduplicate research snippets before they reach the prompt.** Today every Searlo result is concatenated verbatim; the same paragraph from two overlapping SERPs is passed twice. Add a snippet-level dedupe (normalized lowercase hash of first 200 chars) before building the research block. Zero information loss, typically 15–25% shorter.
2. **Cap per-source snippet length.** Any single snippet longer than 600 chars is truncated to 600 with an ellipsis; long Wikipedia paragraph dumps currently blow up the prompt without adding facts the model uses.
3. **Drop the "raw citations list" from the model prompt.** URLs are stored server-side for the WP footer but there's no need to send the full URL list to Mistral — the model doesn't cite them. Currently ~500–1500 tokens/post of pure URLs. Keep them in Deno memory, exclude from the prompt.
4. **Skip the final cross-chunk dedupe pass** (line 3634) when only one chunk exists. That path currently runs unconditionally on small posts and re-sends the whole content once more.

Expected additional 15–25% reduction on the dynamic portion (~1.5–2.5k prompt tokens/post).

### A3. Do NOT change

- The chunking strategy for long generations (locked behavior).
- Any template prompt body.
- Model choice, temperature, JSON mode.
- The DeepSeek/OpenAI paths.

---

## Part B — Searlo credit reduction (avg 12.18 → target ≤ 9/post)

Every `bumpSearloApiCall()` is 1 credit. Audit of hot call sites:

1. **Merge the two social probes at lines 1537–1538** into a single query using the same `site:` OR block plus `youtube.com` in one call. Same signal, 1 credit instead of 2. Saves ~1/post.
2. **Bio-cascade height probe** (line 7675–7686) currently issues a dedicated `"<name> height"` Searlo call even when the earlier cascade already returned pages containing height. Skip when any prior snippet already matched `/(\d)['′](\d{1,2})?|\d{2,3}\s?cm/`. Saves ~0.7/post.
3. **`searlo-socials` gap-fill probe** (line 7773) — already gated by `initialMissingSocials.length >= 2`. Tighten to `>= 3` so we only spend the credit when we're really missing socials, not just missing one platform. Saves ~0.5/post.
4. **Coalesce spouse/children/parents "extra" probes into the existing merged family probe** where they currently run as second-chance queries (grep shows two additional targeted searches when the merged probe returns fewer than N names). Add a memo so we don't re-search the same `(subject, relation)` pair. Saves ~0.5–1/post.
5. **Reuse `cachedResearchCitations` more aggressively.** The research broad-query skip already uses it; extend the same idea to the net-worth verification pass so we only spend a Searlo credit there if none of the cached citations are from trusted finance sources. Saves ~0.5/post.
6. Keep the existing global `SEARLO_MAX_CALLS` cap and per-post concurrency of 2.

Expected combined saving: **~3 Searlo credits per post (~25%)** with the same fact coverage. Nothing here changes which template runs, which fields render, or the image pipeline.

---

## Part C — Observability so we can prove the win

- Add columns `cached_prompt_tokens` (int, nullable) to `bulk_generation_jobs` and `posts`.
- `generate-post` returns `cachedPromptTokens` alongside existing `promptTokens`/`completionTokens`; `bulk-generate` persists it.
- `AllPosts` badge stays as-is; add a small "cache hit %" figure to the bulk-job summary line in `BulkGenerator.tsx` when the number is present. Frontend-only, no template touch.

## Verification after deploy

1. Run a bulk of the same 11 topics and compare:
   - Prompt tokens/post (target: ≤ 10k, down from 15.3k)
   - Searlo credits/post (target: ≤ 9, down from 12.18)
   - `Mistral cache summary` log line shows a non-zero hit rate (target: ≥ 40% on same-template jobs)
2. Spot-check 3 posts against the previous run for identical rendered structure (At a Glance, Parents, Spouse, Children, Net Worth, Featured Image). If any field is missing that was previously present, revert A2.3 first (URL list was the only lossy change).

## Out of scope

- Template layouts / prompts / locked rules
- Image pipeline
- Provider switching, model choice
- Frontend beyond the tiny cache-% readout
