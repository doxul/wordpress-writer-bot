# Never skip a real person

## What happened in the 17-topic run

Four topics were skipped: Laurent & "Arry" Bourgeois, DC Curry, Annie Monroe, Mamoudou Athie. None of them failed — they were all thrown away by a quality gate I added when we built the fictional-character rejection. That gate was written to apply to every subject, not just fictional ones, which is wrong: it rejected an article whenever the finished text contained 5 or more "no information available"-style phrases, or was under 1,800 characters. Mamoudou Athie and DC Curry are real people, so they should have been published.

There is a second cause behind the thin articles: the one-shared-search change capped paid search at 2 per post for everyone. Well-known names don't need more, but a lesser-known person often has nothing in the free sources, and the cap stopped the generator buying the extra search that would have filled the article — so it came out hedge-filled and then got skipped.

## The change

**1. Rejection applies to fictional subjects only.**
A real person is never skipped, never rejected, and always gets a published article — regardless of how thin the research is or how many unknown fields remain. Skipping stays for exactly one case: a fictional character with no encyclopedia record and no usable research.

**2. Lesser-known real people get the extra paid searches they need.**
When "Scrape Google for lesser-known people" is on, the flow becomes:
- Free sources first, exactly as now (Wikipedia, Wikidata, IMDb, FamousBirthdays, Bing/DDG/Yahoo). A name that fills up on free data still costs 0.
- One broad shared paid search, as now.
- If the subject is still thin after that — no encyclopedia record, or the key facts (birth date, occupation, career detail) are still empty — allow up to 2 further targeted paid searches to fill the gaps. Well-known names never reach this, so the typical 1–2 credits per post stays put; only genuinely obscure names spend more, which is what the toggle is for.

**3. Weak articles get strengthened, not thrown away.**
Instead of rejecting a hedge-heavy article, the hedging sentences are removed and the article is written from what we actually have. Rows we cannot fill keep the existing "Not publicly disclosed" wording rather than "unknown" repeated a dozen times.

## Recovering the four skipped topics

Re-run only those four names after the fix and confirm all four publish, with the Bourgeois name spelling corrected by the existing name-resolution step. Report the credits each one spent.

## Technical notes

- `supabase/functions/generate-post/index.ts`: the quality gate at ~13499 becomes `if (subjectClass.isFictional) { ... }` only; the length/hedge/unknown thresholds no longer reject real subjects. Keep the log line so a thin real post is still visible in logs.
- Add a hedge-scrubbing pass before the gate: drop sentences matching `HEDGE_RE` when they carry no other fact, then re-run the existing paragraph splitter so spacing stays correct.
- Budget: replace the flat `SEARLO_TOTAL_BUDGET = 2` (~3502) with a base of 2 plus a `thinSubjectBudget` of 2 more, unlocked only when `use_research` is on, `subjectClass.hasRecord` is false or core bio fields are empty, and `searloCreditsExhausted` is false. Keep the 600 ms gap, single 429/5xx retry and the 402 short-circuit.
- `supabase/functions/bulk-generate/index.ts` (~869) keeps its `rejected` handling for fictional cases; no change needed.
- Bump `BUILD_TAG`, redeploy `generate-post`. No template, prompt, layout or schema changes.
