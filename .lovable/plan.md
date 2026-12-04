# Amazon product search for Listicle 2027: how it works today and how to loosen it

## How it works today (Listicle 2027, read from the current code)

```text
Topic -> 4 search phrases -> Amazon pages -> filters -> pool -> price-band pick -> 30 slots -> writer
```

1. **Search phrases (up to 4):**
   - Phrase 1: the cleaned keyword (drops "best", "top 10", years and so on; keeps "for"). Example: "gifts for step dads".
   - Phrase 2: an AI-shortened phrase (3–6 words) from the title.
   - Phrase 3: the topic with small words removed ("gifts step dads").
   - Phrase 4+: three more AI-made "different angle" phrases. Only the first 4 phrases are kept.
2. **Department:** a keyword list picks one Amazon department from words in the topic (for example "dog" → Pet Supplies, "running" → Sports, "bag" → Fashion). With no match it uses All departments. So "gifts for dog lovers" searches only Pet Supplies.
3. **Pages:** each phrase asks for 3 pages of 10 (30 results). Phrases run 2 at a time, and searching stops once the pool reaches 4 × the item count (120 for 30 items).
4. **Word filter:** each result must contain at least one topic word of 4+ letters (excluding words like gift, gifts, best, for) in its title or bullets. When fewer than 10 survive (or under 20% of results), the filter is dropped for that page batch.
5. **Price searches:** 4 more searches (phrase 1 plus one variant × 2 price levels) limited to Moderate/Expensive price ranges; results are kept only if their price really falls in that band.
6. **Duplicate removal:** same product ID or same normalised title is dropped.
7. **Pick:** keep Amazon's first 3 as top picks, then fill an equal share per price band in Amazon order, then top up from leftovers.
8. **Must have:** a photo and a real Amazon product link. Up to 10 extras are held as spares.
9. **Minimum:** a post publishes with 5+ products; 4 or fewer is skipped.

## Why lesser-known topics end up short

- The "looser search" step (drop the age, drop "unique", swap him/her) exists, but the code only runs it for the 3-best-products template, never for Listicle 2027.
- The automatic department lock (Pet Supplies, Fashion…) hides relevant results Amazon shows under All departments.
- The AI-made phrases drift away from what Amazon shows for the real keyword, and they push Amazon's own best match lower.
- The word filter can throw away good Amazon results whose title doesn't repeat the topic word (for example "gifts for nurses" → a mug that says "RN").
- Only 3 pages per phrase are read, and the search stops early on the first phrase that looks "enough".

## New logic (Amazon-first)

```text
Exact keyword, All departments, pages 1-5 (up to 50)  <- main source, Amazon order kept
   | fewer than 35 unique?
Looser phrases (drop age, "gifts for X" -> "X gifts", him/her -> husband/wife, singular)
   | still fewer than 35?
Broad fallback: recipient only ("gifts for men", "gifts for nurses")
   v
Light cleanup -> price-band pick -> 30 slots (spares kept)
```

1. **Main search = exactly what Amazon shows.** Search the cleaned keyword in All departments, read up to 5 pages (50 results), and keep Amazon's order. No department lock, no AI rewrite of the main phrase.
2. **Turn on the looser follow-up searches for Listicle 2027** when the pool has fewer than 35 unique products, adding to the end of the list so Amazon's best matches stay on top:
   - "gifts for X" ↔ "X gifts"
   - age removed or bucketed (as the top-3 template already does)
   - him/her → husband/wife or men/women
   - plural → singular for the recipient
3. **Broad fallback** when still short: search only the recipient part ("gifts for nurses", "gifts for men"), then the occasion only ("anniversary gifts for her"). This is what guarantees 25+ for rare topics.
4. **Drop the word filter for these results.** Amazon already ranks by relevance. Keep only these safety checks:
   - has a photo and a real product link
   - no repeated product (same ID or same title)
   - removes obviously wrong items: gift cards, e-books/Kindle, digital codes, subscriptions, refurbished/used, and items clearly for the opposite gender when the topic names one (the top-3 template's existing check)
5. **Similar products are allowed.** Only exact repeats are removed; same category or similar items stay, as you asked.
6. **Keep the price-level searches** but run them on the exact keyword in All departments, and use them only to add variety, never to replace Amazon's top results.
7. **AI-made "angle" phrases are removed** from Listicle 2027 (saves one AI call per post too). The legacy Listicle and 3-best-products templates stay as they are.
8. **Goal:** pool of at least 35 so 30 slots plus spares fill. The 5-product minimum stays as the last safety net, but should almost never trigger.
9. **Speed/limits:** at most about 10 Amazon calls per post (5 exact pages + up to 5 fallback pages), with the existing throttle backoff, inside the function time limit.

## Checking it

- Private QTPie test of 20 topics, including thin ones that were skipped before (from the last runs' "<5 products" list), reporting products found per post and how many came from fallback searches.
- Target: every post 25+ products; report any that fall short.

## Technical details

- `supabase/functions/generate-post/index.ts` (listicle flow around the search block): for `isListicle2027`, set `searchIndex = 'All'`, `queryVariants = [cleanedKeyword]`, skip `refineAmazonSearchQuery` and the variant-prompt call, use 50 results (5 pages), skip `filterRelevantProducts`, and run the broader loop (currently gated by `isListicleTop3`) with goal 35.
- New tested helper `supabase/functions/generate-post/l27-search.ts`: `l27FallbackQueries(keyword)` (reuses `top3BroaderQueries`, adds "X gifts" swap, singular, recipient-only, occasion-only) and `l27KeepProduct(p, gender)` (photo/link, gift card/digital/used/refurbished rejects, gender conflict).
- Tests in `l27-search_test.ts`: fallback phrase order, recipient-only extraction, reject list, similar-but-different items kept.
- Batch prepare already stores the chosen products, so batch assembly, repairs and layout are unchanged; already-published posts are untouched.
- Add one AGENTS.md rule: Listicle 2027 search is Amazon-first (exact keyword, All departments, Amazon order) with fallback phrases, no word filter.

## Optional ideas

- Show "products found" per topic in the bulk job report.
