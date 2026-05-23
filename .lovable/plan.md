
## Where the Mistral tokens were spent (per post, listicle of 10)

Each successful post in those 2 bulk runs (mayers gifts + gifts & souvenirs, ~4000+ posts) made **3 Mistral calls**:

### Call 1 — Product selection (`selectUniqueProductsWithAI`)
- **System:** none
- **User prompt:** rules + a list of up to **50 Amazon candidates**, each line = `ASIN | Title | Price | top 2 Features`.
- Typical input: **~2,500–4,000 tokens** (features are the bulk).
- Output: tiny JSON `{"asins":[...]}` → **~150 tokens**.
- This is your single biggest input-token line item per post.

### Call 2 — Intro (`generateWithAI` with intro prompt)
- Input: intro template + topic → **~150–300 tokens**.
- Output: 2 paragraphs → **~250–400 tokens**.
- Smallest call. Already lean.

### Call 3 — Batched products (`ministral-3b-latest`)
- **System prompt** (~1,900 chars ≈ **~480 tokens**): template rules + global title rules + strict output format. Sent once per post (Mistral prefix-cache discount applies on repeats within same job, but only partially).
- **User prompt** (~1,300 chars ≈ **~330 tokens**): topic + 10 compacted Amazon titles.
- **Output:** ~10 × (2 paragraphs + short title) ≈ **~1,400–1,800 tokens**.
- Input ≈ 800, output ≈ 1,600 → this call is already output-heavy.

### Per-post totals (approx, mistral-large-2512 + ministral-3b)
| Call | Input | Output |
|------|------:|------:|
| Selection (large) | 3,200 | 150 |
| Intro (large) | 250 | 350 |
| Batched products (3b) | 800 | 1,600 |
| **Total**            | **~4,250** | **~2,100** |

So ~67% of tokens were **input**, and **~75% of all input tokens come from Call 1 (the 50-candidate selection list)**. Across 4,000 posts that's roughly **13M input tokens just for product selection** — your dominant cost line.

Failed posts that hit Amazon throttling/empty pools made extra retries (cheap), but didn't move the needle vs. selection.

---

## How to cut input tokens further — no speed/quality loss

Goal: shrink Call 1 dramatically (biggest win) and trim Call 3 system prompt repetition, without touching templates, prompts, layout, or rendered content.

### A. Shrink the selection candidate list (biggest win, ~70–80% input cut on Call 1)
1. **Drop the `Features` field entirely** from the candidate list. The selector only needs to pick diverse ASINs by title; features add ~60% of the line size and almost never change the choice.
2. **Drop `Price`** — also unused by the diversity rule.
3. **Compact each title** with the existing `compactAmazonTitle()` (already used in Call 3) before listing. Brand + 3–5 words is enough for the model to judge diversity.
4. **Cap candidates at 30 instead of 50.** Pool quality past rank 30 is noise; we already dedupe and relevance-filter upstream. Saves another ~40%.

Expected: Call 1 input drops from ~3,200 → **~500–700 tokens** per post.

### B. Use a cheaper model for Call 1
- Selection is pure ASIN-picking JSON — switch this single call from `mistral-large-2512` to `ministral-3b-latest` (already used for Call 3). Same selection quality on this trivial task, ~10× cheaper per token.

### C. Trim the Call 3 system prompt (smaller win, but compounding)
- The system block restates "STRICT OUTPUT FORMAT" and "GLOBAL TITLE RULES" verbatim every call. Mistral's automatic prefix caching only discounts identical prefixes within a short window; across a 4000-post bulk job spread over hours it mostly misses.
- Compress the format spec to a single labeled example block and remove duplicated phrasing ("Do NOT", "Do not include any label…"). Target ~280 tokens instead of ~480. Output format stays identical, parser unchanged.

### D. Cache the selection prompt scaffolding
- Move the static rules ("Select exactly N…", "Output strict JSON…") into a `system` message for Call 1 so the prefix-cache hit rate is much higher across consecutive topics in the same bulk job.

### E. Optional: skip Call 1 entirely when pool ≤ ~15
- We already short-circuit when `candidates ≤ targetCount`. Raise that threshold to e.g. 15 (pick deterministically by rank+dedupe). For long-tail topics with thin pools, the AI selection adds tokens but no real diversity benefit.

### Expected combined result
Per post: input ~4,250 → **~1,200–1,500 tokens** (~65–70% reduction). Output unchanged. Speed unchanged or slightly faster (less prompt to transmit, smaller model on Call 1). Content quality unchanged — none of the user-facing prompts (intro, product description, titles) are touched.

---

## What stays locked / untouched
- Listicle template, layout, intro prompt, product prompt, title format.
- Amazon search logic, relevance filter, retry/auto-pause, schema.
- Batched-product output structure and parser.
- Mistral as default provider, model choice for Call 2 + 3 output quality.

## Deploy + verify
- Edit only `supabase/functions/generate-post/index.ts` (`selectUniqueProductsWithAI` + Call 3 system prompt string).
- Deploy `generate-post`.
- Run 1 small bulk job; confirm logs show: candidate list ≤30 entries, no "Features:" in selection prompt, `sys=~1100c` on batched call, and listicle output identical.
