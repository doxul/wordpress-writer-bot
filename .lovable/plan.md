## Problem

On published posts (e.g. bodyscapesstudio.com travel yoga mat list), some product entries show **"Gift Item"** as the title (e.g. "3. Gift Item"). This happens when the AI title-rewrite call fails or returns unparseable output — the code stamps the literal string `"Gift Item"` as a placeholder.

Source: `supabase/functions/generate-post/index.ts`
- Line 335 & 338 — `rewriteProductTitle()` returns `'Gift Item'` on empty result or thrown error
- Line 391 — `generateProductContentCombined()` returns `'Gift Item'` in its outer catch
- Line 381 — when the combined call's parsed title is empty/too long, it retries via `rewriteProductTitle` (which can still land on `'Gift Item'`)

## Fix

Replace the `'Gift Item'` placeholder with a **retry + smart Amazon-title cleanup** fallback chain. Never publish "Gift Item" again.

### 1. Add a `cleanAmazonTitle(amazonTitle)` helper

Deterministic, no AI. Produces a short, brand-led title from the raw Amazon string:
- Strip parenthetical/bracket content `(...)`, `[...]`
- Strip after the first comma or pipe `|` or hyphen `-` separator (Amazon often appends marketing tail after these)
- Remove digits-heavy tokens (sizes like `12oz`, model numbers, years like `2024`)
- Remove common filler words: `for`, `with`, `and`, `the`, `pack of`, `set of`, `inch`, `inches`, `pcs`, etc.
- Collapse whitespace, capitalize first letter of each remaining word
- Take first 6 words max
- If result is empty (extreme edge), fall back to the first 5 words of the original title trimmed

### 2. Update `rewriteProductTitle(amazonTitle, topic)`

- Wrap the AI call in a **retry loop, max 2 attempts** with a 500ms delay between attempts
- On each attempt, accept result only if non-empty AND ≤60 chars
- If both attempts fail → return `cleanAmazonTitle(amazonTitle)` (NOT `'Gift Item'`)
- The catch block also returns `cleanAmazonTitle(amazonTitle)`

### 3. Update `generateProductContentCombined(...)`

- Line 381 fallback (empty/long displayTitle) — still call `rewriteProductTitle`, which now has its own retry+clean fallback
- Line 391 outer catch — return `{ description: 'A great product for your needs.', displayTitle: cleanAmazonTitle(amazonTitle) }`

### 4. Out of scope

- Not changing template layouts, prompts, or any other generation logic
- Not changing the description fallback text (`'A great product for your needs.'`) — user didn't ask
- Not republishing existing posts — only future generations are fixed. (If wanted, can be a separate task.)

### Files touched

- `supabase/functions/generate-post/index.ts` — only the three spots above + new helper

### Verification

- Deploy `generate-post`
- Generate a test listicle post and confirm no `"Gift Item"` appears in titles
- Check edge logs to confirm retry path is exercised cleanly when AI returns short/empty output
