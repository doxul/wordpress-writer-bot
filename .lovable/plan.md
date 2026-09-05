# Which Mistral models the last run of 11 posts used

## What the logs and saved usage show

You picked **Ministral 8B**, and every writing/extraction step did run on it: the article body, the intro, the FAQ/second section, the search-data extraction, the net-worth extraction and the first bio extraction all logged `model=ministral-8b-latest`.

On top of that, four fact-checking helper steps are **hard-wired to Mistral Large** in the code and ignore your model choice entirely:

| Step | Purpose | Model |
| --- | --- | --- |
| Bio fill | pull missing birth date / place / height / family out of search snippets | Mistral Large (fixed) |
| Bio refinement | upgrade weak or vague bio values | Mistral Large (fixed) |
| Body mine | last-resort fact pull from the finished article text | Mistral Large (fixed) |
| Spouse alias | expand a spouse name into alternative spellings | Mistral Large (fixed) |

These are small calls (roughly 100–900 words of input each), which is why the run summary still says 8B — the summary only counts the calls that go through the main path, so the Large calls are invisible there. Logs from the run confirm lines like "Bio refinement (mistral-large-2512) upgraded: fullName, birthPlace, height".

**Ministral 3B:** there is exactly one place in the whole project that calls 3B — picking Amazon product IDs for gift-guide/listicle posts. That path does not run for net-worth articles, and no 3B call appears in the retained logs for this run. So the 3B spend on your Mistral account is not coming from these 11 posts; it is most likely from an earlier listicle run. Log retention is short, so I can confirm this only for the recent window.

## Proposed change (items 2, 3 and 4 only)

The four fact steps keep using Mistral Large by default — nothing about accuracy changes unless you choose otherwise.

1. **Facts model selector.** A "Facts model" dropdown next to the AI model picker in the Bulk Generate tab and the single-post form, defaulting to "Mistral Large (recommended)" so today's behaviour is unchanged. Choosing a cheaper model routes all four fact steps to it.
2. **Safety valve.** Whenever a fact step runs on a cheaper model than Large and comes back empty or unusable, that single call is retried once on Mistral Large. So accuracy of names, dates and family holds even on the cheap setting, and Large is paid for only when the cheap pass fails.
3. **Model reporting.** Every fact call logs the model it used, and the model is stored per step in the post's saved usage, so a run report shows exactly which models were used and at what cost — no more guessing from the Mistral dashboard.

## Technical notes

- `supabase/functions/generate-post/index.ts`: the four hard-coded `model: 'mistral-large-2512'` calls (bio-fill ~L9459, bio-refine ~L9588, body-mine ~L10617, spouse-alias ~L10698) read a new `factsModel` request field, falling back to `mistral-large-2512` when absent. Each gets a one-shot Large retry when the returned JSON is empty/unusable and the facts model was not already Large.
- New nullable `facts_model` column on `bulk_generation_jobs` (migration with grants unchanged), passed through `bulk-generate` into each `generate-post` call; single generations pass it directly.
- Front end: `BulkGenerator.tsx` and `GenerateForm.tsx` get the dropdown (Mistral Large, Ministral 8B, Ministral 3B, Mistral Small) plus the store field; `src/types/index.ts` extended.
- `recordUsage` gains the model name per label, so `posts.token_usage` becomes `{ label: { model, calls, prompt_tokens, ... } }`; the "Request summary" log line lists each distinct model with its call count. `AllPosts.tsx` shows the models used for a post.
- Bump `BUILD_TAG`, redeploy `generate-post` and `bulk-generate`, then verify on one lesser-known topic: default run logs Large for the fact steps, a run with Ministral 8B selected logs 8B plus any Large retries.

