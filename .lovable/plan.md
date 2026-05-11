## Goal

Before searching Amazon for the listicle template, run the topic/title through Lovable AI to convert it into a tighter, product-focused search query. Examples:

- `Best Portable Scanners for Receipts and Invoices` → `portable scanners for invoices receipts`
- `Best Label Makers for Accounting Offices` → `label makers for accountants`

This should improve relevance of returned Amazon products.

## Changes

File: `supabase/functions/generate-post/index.ts`

1. **Add a helper `refineAmazonSearchQuery(topic: string)`** (placed near `searchAmazonTopResults`, ~line 200).
   - Calls Lovable AI Gateway (reuses existing `generateWithAI` / gateway pattern already used in this file) with a tight system prompt:
     - "Convert this article title into a short Amazon product search query (3–6 words). Drop filler words like 'best', 'top', 'guide', 'review', 'in 2025'. Keep core product noun + key qualifier/audience. Lowercase. Return ONLY the query, no quotes or punctuation."
     - User content: the topic/title.
   - Model: same default already used for short utility calls in this file (e.g. `google/gemini-2.5-flash-lite` or whichever lightweight model is already wired in — pick the existing fast one to avoid adding a new model path).
   - Robust fallback: on error, empty result, or output >80 chars, fall back to the original `topic`.
   - Lightly sanitize output (strip quotes, trailing punctuation, collapse whitespace, lowercase).

2. **Use it only in the listicle/product flow** (around line 4877, just before `searchAmazonTopResults`):
   ```ts
   const refinedQuery = await refineAmazonSearchQuery(title);
   console.log(`Amazon search refined: "${title}" → "${refinedQuery}"`);
   const topAmazonResults = await searchAmazonTopResults(refinedQuery, 50, amazonAffiliateTag);
   ```
   - Article / Recipe / Info List / Joke / How-to flows are NOT touched.
   - `selectUniqueProductsWithAI(topic, ...)` still receives the original `topic` so AI relevance scoring is unchanged.

3. **No template / prompt / DB / UI changes.** Listicle template structure, prompts, and product card layout are untouched (locked).

## Out of scope

- Any other template (article, recipe, infolist, joke, how-to).
- Listicle layout, intro prompt, product prompt, product card HTML.
- Bulk-generate retry logic, scheduling, dedup logic.
- New settings or UI toggle (refinement is always-on for listicle; can add a toggle later if you want).

## Verification

- Generate one listicle with a verbose title like `Best Portable Scanners for Receipts and Invoices`.
- Edge function logs should show: `Amazon search refined: "Best Portable Scanners for Receipts and Invoices" → "portable scanners for invoices receipts"`.
- Returned products should be more on-topic than before.
- If Lovable AI fails, log line should still show fallback to original title and generation should succeed.

## Open question

Want this refinement always-on for listicle, or behind a toggle in Settings? Default plan above is **always-on**.
