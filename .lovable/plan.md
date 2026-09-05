# Which Mistral versions ran, and why the Bourgeois name was not corrected

## 1. Models used in the last bulk run (answer, no work needed)

The saved per-post usage for the run that finished at 14:47 UTC today shows:

- **Ministral 3 8B (`ministral-8b-latest`)** — every writing and extraction step: article body, intro, second/FAQ section, net-worth extraction, bio extraction, bio refine, spouse alias. 4–8 calls per post.
- **Mistral Large (`mistral-large-2512`)** — only on posts where a fact step needed it (e.g. the Annie Monroe post: 2 Large calls alongside 8 on 8B). This is the "Facts model" default you left on "Mistral Large (recommended)".
- **No Ministral 3B** in this run.

So: 8B for all writing, Large only for fact-checking helpers.

## 2. The Bourgeois name correction

What the records show:

- The 10:22 UTC run produced the post titled **"Laurent and Larry Bourgeois net worth"** — the correction did work then.
- The 11:29 UTC and 14:44 UTC runs both produced **"laurent and arry-bourgeois net worth"** again (WordPress posts 122094 and 122117 — the latter is the `-2` URL you sent).

The correction code is still in place and still runs for every net-worth topic, and the bulk run does use whatever title the generator returns — so the generator returned the uncorrected name on those two runs. The exact reason is **not confirmed**: the generator's own logs for those windows are no longer retained, so this plan proves it before changing anything.

Most likely causes, in order: the free encyclopedia lookup timed out or was rate-limited (it has a hard time budget and silently gives up), or the hyphen/lowercase form of the stored topic failed one of the acceptance checks on that attempt.

## Plan

1. Call the generator directly with the exact stored topic text — `laurent and arry-bourgeois net worth` — and read the name-fix log line plus the returned title. Repeat 2–3 times to see whether it is intermittent (timeout) or consistent (rejection rule).
2. Fix what that shows:
   - If intermittent: make the lookup resilient instead of silently giving up — longer budget for this one step, a retry, and a small cached table of already-resolved names so a repeat topic never re-queries.
   - If consistent: fix the acceptance rule for the hyphenated/lowercase form.
   - Either way, when the lookup fails, log it loudly so a bulk run reports "name check failed" instead of quietly publishing the typo.
3. Re-test both a typo topic (must come out "Laurent and Larry Bourgeois") and a well-known topic such as "Tom Cruise Net Worth" (must stay untouched).
4. Also correct the stored topic itself in your Topics list, so future runs start from the right spelling even if the lookup is unavailable.
5. Regenerate the corrected article and update WordPress post 122117 in place (the `-2` URL), or point it at the URL you prefer — tell me which and whether the older duplicate pages should be removed.

Nothing about prompts, layout, images or the other posts changes.

## Technical notes

- `supabase/functions/generate-post/index.ts`: `resolveCanonicalSubjectName` (L4414) and its call site (L4806–4826). Failure path currently returns `null` with no distinguishing log; add explicit reason logging (`timeout` / `no-candidate` / `rejected: <rule>`) and surface it on the response so `bulk-generate` can log it per topic.
- Add a small persisted name-resolution cache (table or reuse of the existing bio-facts cache) keyed by normalised raw name so repeat topics skip the network call entirely.
- `bulk-generate/index.ts` already publishes `generateResult.title`, so no change is needed there beyond logging the correction/failure reason.
- Bump `BUILD_TAG`, redeploy `generate-post` (and `bulk-generate` if its logging changes), then run the two verification topics.
