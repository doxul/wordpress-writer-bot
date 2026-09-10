# Fix the missed name variants and stop the wasted search credits

## What I verified in your data

For Jordan Belfort the site has these posts, and this is how the scan treated them:

| Post | Name the scan extracted | Grouped? |
|---|---|---|
| jordan-belfort-net-worth | belfort jordan | yes (with "current") |
| jordan-belfort-current-net-worth | belfort current jordan | yes |
| jordan-belfort-peak-net-worth | belfort jordan peak | no — own group |
| jordan-belfort-then-and-now-net-worth | belfort jordan then | no — own group |
| jordan-belfort-highest-net-worth | belfort highest jordan | no — own group |
| jordon-belfort-net-worth | belfort jordon | no — own group |

So you are right: three word-variants and one misspelling were left out. Two separate causes:

1. **Leftover noise words are treated as part of the person's name.** Words like current, peak, then, highest, forbes, rich, richest, young, money, value, and old years (2015–2017) were never on the strip list, so "Jordan Belfort Peak" reads as a different person than "Jordan Belfort". Across the site this affects about 800 posts.
2. **Misspelled names are never merged into the group.** "Jordon Belfort" is reported as a misspelling in a separate row, but it is not pulled into the Jordan Belfort duplicate group. On a same-surname check alone I count about 650 such pairs on the site.

A third, smaller point: when a short name merged into a longer one, the group was named after the longer key including the noise word ("belfort current jordan"), so even the caught rows read oddly.

## Why the credits went

The finished run made 200,879 paid searches for 84,057 names — about 2.4 per name. Searches were spent on almost every name the free encyclopedia could not confirm exactly, including names that were already sitting inside a duplicate group, one-off names with no traffic, and near-identical spellings of names already searched. The output of that spend was 281 wrong-person rows out of 20,331 findings — so the paid stage produced 1.4% of the value and nearly all of the cost.

## The fix

1. **Extend the strip list** with the measured noise words: current, peak, then, highest, lowest, estimated, final, young, younger, older, early, late, recent, forbes, rich, richest, money, value, vs, versus, plus years 2010–2017. Same list in the database grouping function and the worker so they cannot drift apart.
2. **Merge one-letter spelling variants into the same group.** After names are cleaned, two names group together when their word counts match and exactly one word differs by a single letter (insert, delete, swap or substitution) and every other word is identical — jordon/jordan, sidney/sydney. Names of three letters or fewer never fuzzy-match, and if a name could fuzzy-match two different groups it stays on its own and is reported as ambiguous.
3. **Name each group after the real person**, preferring the encyclopedia-resolved name, then the fullest clean name — never a key with a leftover noise word.
4. **Keep the derivative exclusions exactly as they are** — estate, sister, daughter, mom, death, movie, album and the rest stay separate keywords and never join a person's group.
5. **Cut the paid searching down to where it can change the answer.** A name gets a paid search only when all of these hold: the encyclopedia gave no confident answer, the name is not already inside a duplicate or misspelling group, and it has not already been answered by the 200k cached decisions from the finished run. One search per name, no second attempt. On the numbers above that is a few thousand searches instead of 200k.
6. **Re-run the grouping over the existing 89,992 posts.** Steps 1–4 cost nothing, and step 5 reuses the cached answers, so the re-run should finish in well under an hour and add very few new paid searches.

Still report-only: nothing on the WordPress site is renamed, rewritten or deleted. The CSV keeps its current columns plus the group-person column and your uploaded 90-day traffic figures.

## Technical notes

- Migration: extend `v_filler` in `public.name_audit_group_chunk` with the noise words above; add `name_audit_fuzzy_merge(p_job_id, p_after_key, p_limit)` that walks `name_audit_key_pool` in indexed chunks and sets `canonical_key`/`canonical_name` for single-edit variants sharing all other tokens, skipping keys with more than one candidate; update `name_audit_dupes_chunk`'s best-name pick to reject keys containing any filler token.
- `supabase/functions/name-audit/index.ts`: mirror the new `FILLER` entries; add a `fuzzy` substep between `canon` and `dupes` with its own persisted cursor; gate the paid consensus stage on (no wiki confidence) AND (key not in a group) AND (no cached `nameaudit-v1`/`namefix-v4` decision), and drop the retry so it is one search per name; keep 402-only credit exhaustion handling.
- `src/components/settings/NameAuditButton.tsx`: add the fuzzy substep to the stage line; CSV unchanged apart from the existing Group Person column.
- New job row for the re-run so the completed run's findings and CSV stay downloadable.
