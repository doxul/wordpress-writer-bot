## Problem

On `/best-indie-clothing-finds/`, products 6–10 have no images and their "Buy on Amazon" buttons go to a generic Amazon search page (not a real product). Products 1–5 are fine.

## Root cause (in `supabase/functions/generate-post/index.ts`)

The listicle pipeline pulls up to 50 Amazon results from a single refined query, then runs:
1. `filterRelevantProducts` (relevance filter)
2. `deduplicateProducts` (strict ASIN/title dedupe)
3. `selectUniqueProductsWithAI` (AI picks N diverse products)

For niche topics like "indie clothing finds", the single-query result set + strict dedupe leaves fewer than 10 unique relevant products. The code then hits this fallback (lines ~5063–5077):

```ts
if (finalProducts.length < itemCount) {
  const placeholders = Array.from(..., (_, i) => ({
    asin: `placeholder-${i+1}`,
    title: `Top ${topic} Pick #...`,
    imageUrl: '',                                  // ← no image
    detailPageUrl: `https://www.amazon.com/s?k=${topic}&tag=...`, // ← generic search, not a product
    ...
  }));
}
```

So slots 6–10 render as empty image columns with a button that links to an Amazon search page instead of an actual product.

## Goal

Always render **real** Amazon products (with images and product-specific affiliate links) in every slot. If we genuinely cannot find enough, render fewer cards rather than broken placeholder cards.

## Plan

### 1. Expand the candidate pool with query variations

Add `gatherAmazonCandidates(topic, title, refinedQuery, searchIndex, customTag, targetCount)` in `generate-post/index.ts`:

- Build a small ordered list of query variations:
  1. `refinedQuery` (current behavior)
  2. `topic` itself (raw, lowercased, stop words stripped)
  3. AI-generated alternates — extend the existing `refineAmazonSearchQuery` helper with a `generateSearchQueryVariants(title, topic, n=3)` that returns 3 distinct short queries (different angles: style, audience, product noun).
- For each variation, call `searchAmazonTopResults(...)` and append to a single pool.
- After each batch, run `filterRelevantProducts` + `deduplicateProducts` against the running pool.
- Stop early once we have `>= itemCount * 2` unique relevant candidates (gives the AI selector room to pick diverse items).
- Hard cap: at most 4 search rounds total to stay inside the 50s edge-function budget. Each round already throttles internally.

### 2. Replace the placeholder fallback

In the listicle flow (~lines 5063–5077):

- Remove the placeholder block that injects fake products with `imageUrl: ''` and a generic search URL.
- Instead, after all expansion attempts:
  - If `finalProducts.length >= itemCount` → render `itemCount` (today's behavior).
  - If `finalProducts.length < itemCount` but `>= 5` → render only the real products we have, and adjust the H2 ("Top N {topic} in 2026") to use the actual count.
  - If `finalProducts.length < 5` → log a warning and still render whatever real products exist (no placeholders). The post is short but every card is real.

### 3. Defensive render guard

In the `productBlocks` map (~lines 5127–5142), skip any product whose `imageUrl` is empty AND whose `detailPageUrl` does not contain `/dp/` (i.e. not a real product page). This is belt-and-suspenders so a stray non-product can never sneak through again.

### 4. Logging

Add a single summary log right before rendering:
```
Listicle "<topic>": pool=<X> candidates from <Y> queries, kept=<Z>, rendered=<N>
```
So we can see in edge logs when a topic is too narrow.

## Files touched

- `supabase/functions/generate-post/index.ts` — add `generateSearchQueryVariants` + `gatherAmazonCandidates`, replace placeholder fallback, add render guard, dynamic H2 count.

## Out of scope

- No template / prompt / layout changes (templates remain locked).
- No DB schema changes.
- Other templates and the standalone `amazon-search` function untouched.
- Existing posts on WordPress are not modified — re-generate the article to get clean results.
