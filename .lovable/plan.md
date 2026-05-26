# Add Searlo research context to article (net worth) generation

## Goal

For lesser-known subjects like Pepi Sonuga, give the chosen AI (Mistral Small 3B, etc.) real source material before it writes the article. We fetch the top Google results via Searlo, scrape their main text, and inject everything into the article prompt as a `RESEARCH SOURCES` block. The AI then rewrites that material according to the user's existing custom prompt and format — no template/prompt changes required.

## Scope

- Only the `article` template (net worth / bio / explainer) in `supabase/functions/generate-post/index.ts`.
- Only affects the **main article content** call (line 3904 `aiCalls.push(generateWithAI(filledArticlePrompt))`).
- Does NOT change: the locked Article template prompt, the heading/figure pipeline, the bio cascade, listicle/recipe/joke/fashion/info-list templates.

## How it works

1. **Before Phase 2**, after `headingFigure` is resolved and `filledArticlePrompt` is built (~line 3895), kick off a new helper `gatherArticleResearch(topic)` in parallel with the existing AI / YouTube / image / bio cascade promises.
2. `gatherArticleResearch(topic)` runs 2 Searlo queries in parallel:
   - `"{topic}" net worth biography career`
   - `"{topic}" wiki age born`
   Merge + dedupe by URL, drop obviously irrelevant domains (pinterest, facebook, x.com, instagram, tiktok, youtube, amazon, ebay, imdb pages already scraped elsewhere is fine to keep), keep **top 5** unique URLs.
3. Fetch each URL with an 8s timeout, in parallel. Strip HTML to text using the existing helpers in this file (same pattern used by `fetchSearloJokes` / bio scrapers — `removeScripts`, basic tag strip, collapse whitespace). Cap each page at ~3,500 chars and the combined block at ~14,000 chars to stay within model context and the 50s edge-function budget.
4. If at least one page scrapes successfully, prepend a `RESEARCH SOURCES` block to `filledArticlePrompt`:

   ```
   You will write the article below using the user's instructions.
   Use the following web research as your factual ground truth.
   Prefer facts that appear in multiple sources. If a fact is missing, omit it rather than invent.
   Do NOT quote the sources verbatim and do NOT mention them.

   RESEARCH SOURCES:
   [1] {url1}
   {scraped text 1}

   [2] {url2}
   {scraped text 2}
   ...

   ---
   USER PROMPT:
   {existing filledArticlePrompt}
   ```

   The user's prompt and the `NET_WORTH` consistency instruction stay exactly as they are today — we only prepend research, never replace.
5. If Searlo returns zero usable pages (key missing, rate-limited, all fetches fail), fall back to the current behavior (call `generateWithAI(filledArticlePrompt)` unchanged). Article generation never blocks on research.
6. Log: number of Searlo results, number of pages scraped, total chars injected, per-URL fetch ms. Helps debug coverage on obscure subjects.

## Timing / safety

- All Searlo + scrape work runs **in the same `Promise.all` batch** as the existing parallel calls. The main article AI call still runs once — we just await research first via `Promise.all([researchPromise, ...other prep])` and then push the article call. To keep total wall time within the 50s edge limit, the research promise has a hard 12s overall timeout; on timeout we proceed without research.
- No new secrets — uses existing `SEARLO_API_KEY`.
- No DB / schema changes. No frontend changes.

## Files

- `supabase/functions/generate-post/index.ts`
  - Add helper `gatherArticleResearch(topic): Promise<string>` (returns the formatted `RESEARCH SOURCES` block or empty string).
  - In the article branch, around line 3895–3904, await research with hard timeout and prepend to `filledArticlePrompt` before `aiCalls.push(generateWithAI(filledArticlePrompt))`.

## Out of scope

- Changing which AI model is used (user still picks at Bulk Generate).
- Modifying the locked Article template prompt or its output format.
- Backfilling already-published posts (user re-runs bulk for any subject they want refreshed).
- Adding a UI toggle (research kicks in automatically for every article generation; cost is one Searlo round + up to 5 page fetches per post).
