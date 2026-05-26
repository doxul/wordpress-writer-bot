# Fix: Net worth heading figure is wildly wrong

## Problem
Article for Mamoudou Athie posted $500 Million; Google shows $1.5–3M. The heading-figure path now goes through Searlo + main AI provider (Mistral/etc), but two things are sabotaging it:

1. **Bad search query.** `generateWithPerplexity()` uses the *entire heading prompt* (the verbose "What is the latest estimated net worth figure for {{TOPIC}}…even if you don't have data speculate…") as the Searlo query. That's 300 chars of LLM instructions, not a search query — Searlo returns noisy unrelated celeb pages, and figures from those bleed in.
2. **Extractor is allowed to guess.** The user's template prompt literally says *"Even if you don't have any data… speculate"*. When Searlo snippets are weak/off-topic, the extractor invents `$500 Million`.

The template prompt is locked (memory rule: never modify user prompts). So the fix lives in the edge function — build a clean search query from the topic, and constrain the extractor to use only on-subject evidence.

## Plan
Edit `supabase/functions/generate-post/index.ts` in the article branch only (around lines 3675–3716):

1. **Add `searloNetWorthSearch(topic)` helper** for the heading-figure path:
   - Run 2 focused searches in parallel:
     - `"{topic}" net worth 2025`
     - `"{topic}" net worth site:celebritynetworth.com OR site:wikipedia.org OR site:forbes.com OR site:thethings.com OR site:wealthypersons.com`
   - Merge top results, dedupe by URL.
   - Filter snippets to those whose title or snippet contains the topic name (case-insensitive) — drops unrelated celebs.

2. **Rewrite the heading extractor prompt** (used only for the heading figure, not other Perplexity-replacement calls):
   - Hand it the filtered snippets + citations.
   - Instruct: extract every dollar figure attributed to the named subject, list them with their source, then pick the **median** of authoritative sources. If 0 on-subject figures are found, return empty string (we'll fall back).
   - Forbid speculation; require evidence-backed answer.

3. **Fallback chain** when extractor returns empty:
   - Try one more Searlo pass with `"{topic}" worth` and the same extractor.
   - Only if still empty, call the original `generateWithAI(filledHeading, true)` (LLM guess, preserves current behavior so heading never stays blank).

4. **Logging:** print the candidate figures and chosen median so we can audit in edge-function logs.

5. **Out of scope:**
   - Don't touch `generateWithPerplexity()` callers used for bio queries — those need broad search.
   - Don't modify the user's `heading_prompt` template text.
   - Don't change recipe / listicle / joke / fashion / info-list branches.

## Technical detail
- New helper lives next to `searloWebSearch`, calls it twice with `Promise.all`.
- Heading-extraction prompt is inline in the article branch, separate from the generic `generateWithPerplexity` extractor (so bio-fill behavior stays identical).
- Topic-name filter: lowercase contains check on first+last token of `topic`.
- Median calc: parse `$N (Million|Billion|K|Thousand)?`, normalize to USD numeric, sort, pick middle; reformat back to `$X Million` style to match template expectations.

## Files
- `supabase/functions/generate-post/index.ts` — article-branch heading-figure logic only.
