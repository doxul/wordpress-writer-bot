# Info List posts ship with too few items — fix

## What's happening

Both URLs are Info List posts (template `daacdf00…`, type `infolist`, `item_count = 10`) generated with Mistral:

- `best-web-hosting-services/` → 5 items (`mistral-large-2512`)
- `best-managed-wordpress-hosting/` → 3 items (`mistral-large-2512`)

The prompt at `supabase/functions/generate-post/index.ts:3414-3423` correctly asks for *exactly* `${listItemCount}` (=10). The model returns fewer for three compounding reasons:

1. **Response gets truncated.** The Mistral request at line 2140 sends `model`, `messages`, `temperature` only — **no `max_tokens`**. Mistral defaults are limited and 10 × ~150-word items + features + FAQs easily blows past it.
2. **JSON mode is off for this call.** `generateWithAI(mainPrompt, true)` at line 3428 passes `strictUserPrompt=true` but `jsonMode=false`, so Mistral isn't pinned to a JSON response — it often pads with prose that eats the token budget.
3. **The repair parser silently hides truncation.** `robustJsonParse` (3434-3463) closes unclosed brackets, so a response cut mid-item ends up as valid JSON with only the complete items kept. We then ship those few items without ever retrying.

Earlier `ministral-3b-latest` runs in the table are even worse — that model is too small for a 10-item structured generation, and there's no guard.

No prompt or template HTML changes — Info List template stays locked.

## Fix (one file: `supabase/functions/generate-post/index.ts`)

### A. Stop truncation on the main infolist call (~lines 3425-3431)

1. Pass `jsonMode = true` to the main generation call so Mistral honors `response_format: json_object` and skips prose padding.
   - Change `generateWithAI(mainPrompt, true)` → `generateWithAI(mainPrompt, true, undefined, undefined, true)`.
2. Add a generous `max_tokens` to the Mistral request body in `generateWithAI` (line 2140) — gate by `jsonMode` so other callers aren't affected: when `jsonMode` is true, send `max_tokens: 8000`. Match what we already send to Claude (8192).
3. Same treatment for the OpenAI/DeepSeek branches that don't already cap tokens.

### B. Detect and recover from short responses (after parse, ~line 3492)

4. After `const items = parsed.items || [];`, if `items.length < listItemCount`, run a **top-up call** asking only for the missing slots. Pass the names already produced so the model returns *different* items, with the same JSON shape:
   ```
   You returned N items. Return ONLY the remaining (listItemCount - N) items
   as a JSON array under "items", using the exact same per-item schema.
   Do not repeat any of these names: [a, b, c…]
   ```
   Parse with the same `robustJsonParse`, then concat. Allow up to 2 top-up rounds.
5. If after top-ups we still have fewer than `Math.max(5, Math.ceil(listItemCount/2))` items, mark the post `error` instead of publishing a stunted listicle (mirrors the existing `LISTICLE-EMPTY` safety pattern at line 7687).

### C. Guard against undersized models (~line 3375)

6. Before the main call, log the effective model and, if the user picked a tiny model (e.g. `ministral-3b-latest`), still run the request but force `jsonMode + max_tokens=8000`. Add a console warning so future short outputs are diagnosable.

### D. Logging

7. Add `console.log` lines for: requested `listItemCount`, parsed items count after first call, after each top-up, and final count. So we can confirm the fix from edge function logs without re-fetching the live posts.

## Out of scope

- Info List template HTML, CSS, prompts — locked, unchanged.
- The two existing short posts (`/best-web-hosting-services/`, `/best-managed-wordpress-hosting/`, etc.) — those are already published. After the fix they can be regenerated from the queue.
- Other templates (Listicle/Amazon, Recipe, Article, Joke, Fashion News) — Amazon listicle already has its own deterministic-fill safety net (line 7681); we're not touching it.

## Verification after build

1. Regenerate one of the affected topics (e.g. *best web hosting services*) and confirm the rendered post has 10 entries.
2. Check function logs for the new `infolist items: requested=10 firstPass=X afterTopup=10` line.
3. Spot-check a non-services info list topic to ensure top-up doesn't introduce duplicates.
