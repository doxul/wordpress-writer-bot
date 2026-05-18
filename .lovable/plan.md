## Phase 3: Speed up Listicle / bulk generation without affecting quality

The recent bulk-generation logs show two real problems on the Listicle path (Mother's Day gift guide topic):

1. **Mistral rate-limit cliff.** All 10 product calls fire at once via `Promise.all`, hit 429 simultaneously, both retries also 429, and the post ships with **most products dropped** (`Dropped 9 product(s) with unusable AI descriptions; rendering 1`). This is the actual quality regression we should fix first.
2. **Amazon search is fully sequential.** Query variants run one after another, and within each variant pages 1–5 run sequentially with a 1.2 s sleep between pages. That's ~10–25 s before any AI work even starts.

Everything else (intro + product calls + featured image already run in `Promise.all`, featured image scrape is fast) is fine. No template, layout, or prompt changes. All work in `supabase/functions/generate-post/index.ts`.

### Where the time goes today (Listicle path, 10 products)

```text
Amazon refine + variant gen          ~3s
Amazon fetch loop (sequential)
  ├─ variant 1: 5 pages × ~1.2s      ~7–9s
  └─ variant 2 (only if pool short)  ~7–9s
AI product selection                 ~3–5s
Parallel batch:
  ├─ intro                           ~4–6s
  ├─ featured image (Google→Bing)    ~1–2s
  └─ 10 × generateProductContent     ~8–15s normally,
                                     but ALL fail with 429 today
Total: ~30–50s (and quality broken)
```

### Concrete changes (in priority order)

#### A. Stop the Mistral 429 cascade — concurrency cap + retry-after backoff
(Lines 540–600 `generateProductContentCombined`, 481–512 `rewriteProductTitle`, 5219–5240 product `Promise.all`)

This is the highest-impact change because it directly fixes the quality regression visible in the logs.

1. **Add a tiny concurrency limiter** in `generate-post/index.ts` (no new deps) and use it to dispatch the 10 product promises with a cap of `MAX_CONCURRENT_PRODUCT_AI = 4` (configurable constant). Same shape today — still returns an ordered array via `Promise.all` after every slot drains. Spreads the 10–12 Mistral calls over ~3 waves instead of one stampede.
2. **Add 429-aware retry** inside `generateWithAI` for the Mistral branch (line 1229–1234). On 429, parse `Retry-After` header if present, else exponential backoff `[800ms, 1800ms, 4000ms]`, max 3 attempts, then throw. Today a single 429 propagates straight to "Skipping product", so even with cap-4 we still need this safety net.
3. **In `generateProductContentCombined`**, when the combined call fails the description-length check, skip the `rewriteProductTitle` fallback call entirely if the displayTitle was already extracted from the combined output (we already had it). When it does need to run, gate it through the same concurrency limiter so it can't fire 10 more Mistral calls in parallel during a rate-limit storm.

No prompt changes. No model swap. Quality goes UP because near-zero products get dropped.

#### B. Parallelize Amazon variant fetches
(Lines 5178–5187)

Today: `for (const q of queryVariants) { await searchAmazonTopResults(q, ...) }` — 4 variants run strictly sequentially even though the first 1–2 usually fill the pool, the others get skipped, but only after waiting for each.

Change to a small parallel fetcher:
1. Fire the first 2 variants in parallel with `Promise.all`. If their combined unique pool ≥ `targetPool`, stop.
2. Only if still short, fire variants 3+4 in parallel as a second wave.

PA-API throttle: 2 concurrent calls each hitting different keywords is well within Amazon Product API per-second limits (the existing 1.2 s sleep is per-page within one call, not a per-second account limit).

Saves ~5–8 s on most Listicle runs.

#### C. Trim Amazon pages-per-variant from 5 → 3 by default
(Lines 299–322 `searchAmazonTopResults`)

We currently fetch 50 results per variant (5 pages × 10) just to keep ~10–15 after the relevance filter. With 2 variants running in parallel (change B), 3 pages × 2 variants = 60 raw products, plenty for `selectUniqueProductsWithAI` to pick 10 from.

1. Change the default `targetCount` call site at line 5183 from `50` → `30` (3 pages).
2. Inside the loop, keep the existing early-exit when `pageResults.length < pageSize` so quiet keywords still terminate fast.

Saves another ~4–5 s per variant fetched. Combined with B, Amazon stage drops from ~10–25 s to ~5–8 s.

No quality loss: the relevance filter and AI selection step are unchanged; the candidate pool size before AI selection is the same order of magnitude as today (~50–60).

#### D. Reduce per-page sleep when only 2–3 pages are needed
(Line 308)

The 1.2 s `setTimeout` between pages was sized for 5 sequential pages. With 3 pages it can drop to 600 ms without tripping PA-API throttling. Save another ~1–2 s per variant.

### What does NOT change

- Listicle template structure, brand titles, product card HTML, intro/conclusion prompts — locked.
- Number or kind of AI providers used. Mistral large stays the default.
- Featured image / Bing/Google scrape pipeline — already parallel inside the big `Promise.all`.
- Other templates (Net Worth, Recipe, Joke, Article, Info List, Fashion News) — untouched.
- AI model choice for any call. No quality trade-off via cheaper models.

### Expected impact (per Listicle article)

| Stage         | Today        | After        | Savings        |
|---------------|--------------|--------------|----------------|
| Amazon fetch  | 10–25 s      | 5–8 s        | ~5–17 s        |
| Product AI    | 8–15 s (or fails with 429) | 10–14 s clean | quality fix    |
| Total         | 30–50 s      | 20–28 s      | ~10–22 s + quality |

Mainstream / clean run: faster. Rate-limited run: dramatically better (full 10 products instead of 1 + dropped warnings).

### Risks & mitigations

- **Concurrency-cap helper** must preserve order. Mitigation: return a fixed-length results array assigning each settled promise back to its input index.
- **Mistral 429 backoff** could push the longest-running article toward the edge function's hard limit when paired with a fast retry. Mitigation: cap to 3 retries with 800 / 1800 / 4000 ms backoff (≤ ~7 s extra worst case for any single call) and keep the existing "skip the product" path as the final fallback so we never hang the edge function.
- **Trimming Amazon pages** could reduce candidate pool on niche topics. Mitigation: the existing `if (pool.length >= targetPool) break;` and the new parallel-variant wave 2 (change B) automatically fetch more candidates when the pool is short.

### Out of scope

- Switching the main AI provider.
- Changes to non-Listicle templates.
- Caching Amazon results across articles.
- Streaming output to the client.

### Acceptance checks

1. Re-run the failing topic ("best gifts for moms 2025") and verify the log shows `Dropped 0 product(s) ...` and 10 product paragraph-count lines.
2. Wall-clock for a clean Listicle run drops to ~20–28 s.
3. No new errors in `supabase--edge_function_logs` for `generate-post`.
4. Other templates still generate within their normal range (no regression).
