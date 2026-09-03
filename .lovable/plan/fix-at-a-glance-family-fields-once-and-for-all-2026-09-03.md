# Fix At-a-Glance family fields once and for all

## What the data shows

The same four topics were generated three times tonight. The family rows flip between runs on identical inputs:

| Subject | 18:03 run | 18:17 run | 18:35 run |
|---|---|---|---|
| Tom Cruise — Parents | Thomas Cruise Mapother III (Father) & Mary Lee Pfeiffer (Mother) | Not publicly disclosed | Not publicly disclosed |
| Jackie Chan — Parents | Charles Chan (Father) & Lee-Lee Chan (Mother) | Not publicly disclosed | Not publicly disclosed |
| Rihanna — Children | (unknown) | 3 - RZA, Riot Rose & Rocki Irish | Not publicly disclosed |
| Shakira — Spouse | Gerard Piqué | Not publicly disclosed | Not publicly disclosed |

The pipeline can find these facts — it found them earlier the same evening and then lost them. So this is not a missing-source problem or a prompt problem: it is an unreliable-lookup problem.

Two confirmed contributors:

1. **The public data source is queried without retries and without a User-Agent.** Family fields (parents, children, spouse/partner) are resolved in one extra label-lookup call after the main entity fetch. If that single call is slow, rate-limited or refused, every family field silently becomes empty for that post — the code logs it and moves on. Wikimedia throttles unidentified clients, and a bulk run fires many of these calls back to back, which is exactly why the first run of the evening succeeded and later runs degraded.
2. **Nothing is remembered between posts or runs.** Each generation starts from zero, so a fact confirmed an hour ago is re-derived from scratch and can be lost again. There is no facts cache table in the database today.

Also confirmed while checking the source data: for Shakira only the father is recorded there (no mother), and she has no formal spouse record — only partner records. That is why her row was father-only and why her spouse depended entirely on the flaky partner lookup. Rihanna's parents are likewise not in that source and had to come from the encyclopedia infobox. So even a perfect lookup needs more than one source per field.

Well-known people fail for the flakiness reason; lesser-known people fail for a different reason (no structured record at all), and they need the free text-based backstops to be reached instead of skipped.

## The fix

**1. Make the family lookup reliable**
- Send a proper identifying User-Agent on all encyclopedia/structured-data requests.
- Retry the family label lookup up to 3 times with backoff on timeout, 429 and 5xx, and raise its timeout.
- Split the one big label call into a small dedicated family call (parents, children, spouse, partner) plus the rest, so a heavy batch can no longer take the family fields down with it.
- On total failure, mark the fields as "lookup failed", not "absent", so downstream backstops still run.

**2. Remember confirmed facts across runs**
- Add a `bio_facts` cache table keyed by normalized subject name, storing each field with its source and timestamp.
- Read it before the cascade; write every newly confirmed field to it.
- Cached family values are reused when the live lookup fails, so a fact confirmed once never regresses to "Not publicly disclosed" again. This also cuts lookup calls on repeat topics.

**3. Never overwrite a known value with a blank**
- Add a merge guard: a later source may fill an empty field or improve formatting, but may never replace a resolved person name with an empty value or a status phrase.

**4. Always reach the backstops when structured data is thin**
- When parents/children/spouse are still missing after the structured source, run the encyclopedia infobox parse (this already exists and is what produced Rihanna's parents) and then the existing free-source family probe, instead of stopping early.
- Keep the existing anti-hallucination rules exactly as they are: names only, no status phrases, must be tied to this subject, no training-memory guesses. Rather show "Not publicly disclosed" than a wrong name.

**5. Make failures visible**
- Persist a small per-post `bio_diag` (per family field: chosen source, or the reason it stayed empty — lookup_failed / no_record / rejected_unverified). This turns the recurring "At a Glance is giving issues" into something diagnosable in one query instead of a guessing game.

No changes to Searlo usage (all added sources are free), no template, prompt, layout or styling changes, and no change to the wording of the existing fallback text.

## Verification

- Regenerate the same four topics (Jackie Chan, Tom Cruise, Shakira, Rihanna) twice back to back and confirm the family rows are identical in both runs and populated: Tom Cruise and Jackie Chan parents, Rihanna children, Shakira spouse/partner.
- Add two lesser-known topics and confirm they either fill from the free backstops or report a clear reason in `bio_diag`.
- Confirm Searlo credits per post stay in the current 5–14 range.
- Report before/after per field with sources.

## Technical notes

Work is confined to the bio cascade in `supabase/functions/generate-post/index.ts` (`runBioCascade` and the structured-data block around lines 6870–7215), plus one migration adding `public.bio_facts` (with grants and RLS matching existing tables) and a `bio_diag` jsonb column on `posts`. Existing published posts are not modified.
