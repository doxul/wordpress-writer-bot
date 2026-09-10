# Fix the missed "Clay Travis" style posts in the name report

## What I found in your data

The three posts on the site are:

| Post | Name the scan extracted | Group it landed in |
|---|---|---|
| clay-travis-100-million-dollars-net-worth | 100 clay dollars million travis | group A |
| clay-travis-100-million-net-worth | 100 clay million travis | group A |
| clay-travis-net-worth | clay travis | on its own |

Two separate causes:

1. **Money words and figures are treated as part of the person's name.** `100`, `million` and `dollars` were never on the words-to-ignore list, so "Clay Travis 100 Million Dollars" reads as a different name than "Clay Travis". Across the site 415 names still carry a bare number and 104 carry million/billion/dollars.
2. **The short-name-into-long-name merge silently skipped some names.** The rule that pulls "Clay Travis" into the longer variant exists and, when I ran it by hand on this exact name, it does produce the right answer — but the finished run left it unmerged. 356 names in the last run are in the same state: a longer variant exists, the rule matches, yet the name stayed on its own. The pattern is scattered evenly across the alphabet, which points at the merge step running while the name pool was still being filled, so the longer variant was not visible yet. That is the part I have not proven line by line, so verifying it is the first step of the work rather than an assumption.

## The fix

1. **Ignore money words and figures when reading a name.** Add any bare number, plus million, millions, billion, billions, thousand, trillion, dollar, dollars, usd, crore, lakh, worth-of. "Clay Travis 100 Million Dollars Net Worth" then reads simply as "Clay Travis", so all three posts land in one group with no merge step needed at all.
2. **Order the steps so the merge cannot run early.** The short-into-long merge only starts once the name pool is fully built, and it repeats until it stops changing anything.
3. **Add a verification sweep at the end.** Before a run is marked finished, count names that still have a longer variant they should have merged into. If any remain, run the merge on exactly those names and re-do the grouping for them. A run cannot report "done" while that count is above zero, and the number is shown in Settings.
4. **Name each group after the real person**, never after a key holding a leftover figure or money word.
5. **Free re-match over all 89,992 posts** with the corrected rules. No paid searches at all in this pass; already-answered names stay answered.

Relatives and money/legacy words (mother, sister, daughter, estate, heir, inheritance and the rest) keep a post out of a person's group exactly as they do now.

Still report-only: nothing on the WordPress site is renamed, rewritten or deleted. The report keeps its current columns and your uploaded 90-day traffic figures.

## Technical notes

- Migration: extend `v_filler` in `public.name_audit_group_chunk` with `^[0-9]+$` token stripping (numeric tokens dropped via a regex test rather than a literal list) plus million/millions/billion/billions/thousand/trillion/dollar/dollars/usd/crore/lakh; mirror the same list in the worker's `FILLER`. Reject any key containing a filler token in `name_audit_dupes_chunk`'s best-name pick.
- Add `name_audit_unmerged_count(p_job_id)` returning the number of keys where `canonical_key = person_key` while a strict-superset pool key passes `name_audit_is_subseq`, and `name_audit_canonicalize_keys(p_job_id, p_keys text[])` to re-run the containment merge for a targeted key list.
- `supabase/functions/name-audit/index.ts`: make the `linking` substeps strictly sequential with a persisted `pool_complete` flag gating `canon`; loop `canon` + `name_audit_canonical_collapse` until it reports zero updates; add a `verify` substep after `dupes` that calls the count RPC, feeds any stragglers through `name_audit_canonicalize_keys`, re-runs `dupes` for the touched canonical keys, and only then sets `status = done`. Paid-search gating (`looksMisspelled`, cache reuse, 402-only exhaustion) unchanged.
- `src/components/settings/NameAuditButton.tsx`: show the verify substep and the remaining-unmerged count; CSV schema unchanged.
- New job row for the re-match so the finished run's 24,008 findings and CSV stay downloadable.
