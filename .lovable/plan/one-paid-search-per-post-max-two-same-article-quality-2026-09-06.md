# One paid search per post (max two), same article quality

## Why we're at 4.7 credits per post today

Five separate parts of the generator each buy their own searches, and none of them share what they bought:

| Buyer | Queries it fires today |
| --- | --- |
| Net worth figure | 1–3 (`"name" net worth 2025`, then a trusted-sites query, then a broad one) |
| Bio gaps (age, birthplace, height, family) | up to 6, one per missing field |
| Profile links | 1 |
| Research block for the writer | 1–2 |
| Family / extra data calls | 1 |

Each already has free sources in front of it (Wikipedia, Wikidata, IMDb, FamousBirthdays, Bing, DuckDuckGo, Yahoo), which is why the count varies 2–7. The waste is that the same person is searched several times over for different facts.

## The change

**One shared evidence pool per post.** The first time any part of the generator genuinely needs paid search, it buys exactly one broad query built from the subject's name that covers everything we ever ask for — net worth, birth date, birthplace, height, profession, family, official accounts — and pulls the maximum results that query returns. Those results go into a single pool for the post.

Every other part then reads the pool instead of buying its own search: the net-worth extractor, the bio field extractor, the profile-link finder, and the research block handed to the writer. No second purchase for a fact that's already sitting in the pool.

**Free sources still go first, unchanged.** Nothing paid is bought while the free cascade is still filling fields. A post whose facts all come from Wikipedia/Wikidata/IMDb keeps costing **0 credits** — Jackie Chan cost 2 last run and should drop to 0–1.

**Hard ceiling of 2.** The pool query is credit 1. A single second credit is allowed in one case only: the pool came back with nothing about this subject (wrong-person results, or a fictional character whose name returns junk), in which case one refined query is bought using the resolved real name or the actor/show name. After that, no more paid search for that post — remaining gaps fall back to today's free behaviour and the existing deterministic fallbacks.

## Keeping quality identical

- The pool query asks for the maximum result count and keeps longer snippets per result, so one purchase carries at least as much evidence as the 4–7 narrow purchases did.
- Page scraping stays as-is (it's free), so the writer's research block keeps the same depth.
- The net-worth extractor keeps its trusted-source preference and its "NONE rather than guess" rule — it just reads the pool.
- Bio field extraction, At a Glance rows, profile-link rules for fictional characters, photo selection, prompts, templates and layout are untouched.
- Failed searches still retry once without burning a second credit.

## Verification

Re-run the same 7 topics on Z.ai and compare against this run's baseline:
- credits per post: baseline 4.7, target 1–2, several at 0
- time per post must not exceed the 53 s baseline
- read all 7 posts side by side with the current ones: At a Glance rows filled the same, profile links correct, figures the same or better-sourced, article body unchanged in structure and depth

## Technical notes

`supabase/functions/generate-post/index.ts`: introduce a lazily-populated `sharedEvidencePool` (snippets + citations + on-subject index) fed by one `searloWebSearch` call with the maximum limit; rewrite `runRound` in the net-worth lookup (~7475), the `bioQueries` block (~11235), `searchSocialsViaSearlo`, `generateWithSearlo` (~7255) and the research-block queries (~7250) to consume the pool. Set `SEARLO_TOTAL_BUDGET = 2` (~3525) and retire the separate `SEARLO_MAX_CALLS` sub-budget (~9516) since the cascade no longer issues its own queries. Keep `acquireSearloSlot`, the 600 ms gap, the 429/5xx single retry, the query cache and the 402 `searloCreditsExhausted` short-circuit. Bump `BUILD_TAG`, redeploy `generate-post`. No schema, prompt, template or WordPress changes.
