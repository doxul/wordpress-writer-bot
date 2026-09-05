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

## Proposed change

Make the four helper steps stop ignoring your selection, while keeping accuracy:

1. Route all four through the same model selection as the rest of the post, so 8B means 8B everywhere.
2. Keep one safety valve for facts: if the small model returns nothing usable for the bio fill or refinement step, retry that single call once on Mistral Large. This keeps the accuracy of names, dates and family intact but only pays for Large when the cheap model actually fails.
3. Log the model on every one of these calls and record it in each post's saved usage, so a run report shows exactly which models were used and how much each cost — no more guessing from the dashboard.
4. Optional, tell me if you want it: a small "Facts model" selector next to the AI model picker, defaulting to "same as content model", so you can deliberately keep Large for fact extraction if you prefer.

## Technical notes

- File: `supabase/functions/generate-post/index.ts`. Hard-coded `model: 'mistral-large-2512'` at the bio-fill, bio-refine, body-mine and spouse-alias calls (around lines 9459, 9588, 10617, 10698) becomes the effective request model, with a single Large retry for the two bio steps.
- Model names are added to the per-label `token_usage` JSON already stored on `posts`, and to the "Request summary" log line.
- No prompt or template changes; the locked templates stay untouched.
- Bump `BUILD_TAG`, redeploy `generate-post`, then verify on one lesser-known topic that the logs show only the selected model (plus a Large retry only if the cheap pass fails).
