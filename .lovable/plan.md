# Spend searches only on clearly wrong names — and put the corrected name in the right group

## What is happening today

The scan has two parts. Grouping name variations is free. The paid search is the "who was really meant" check, and it runs for every name the free encyclopedia could not confirm — including one-off names that nobody searches for. That is where the credits go.

Separately, when the paid search does find the right person, the result is only written out as its own "wrong person" row. So "Kay Upton Net Worth" is reported on its own instead of being pulled into the Kate Upton group with her other posts — which is what you actually want to see in the report.

## The change

1. **Only pay for names that look genuinely wrong.** A name gets one paid search only when all of these hold:
   - the free encyclopedia gave no confident match, and
   - the name is not already inside a variation group, and
   - it has not already been answered by a remembered earlier decision, and
   - it looks like a real attempt at a person's name that is *close to but not equal to* a known person — i.e. one part of the name is a near-miss (Kay/Kate, Jordon/Jordan, Bardot/Gadot) rather than a name with no resemblance to anything known.
   Names that are simply obscure but spelled fine are left alone and cost nothing. One search per name, never a second.
2. **The corrected name joins the real person's group.** When a search resolves a name, that name is re-pointed at the corrected person's group key, so its posts appear inside the Kate Upton group alongside "Kate Upton Net Worth" and its other variants, with the correction shown as the reason. The standalone "wrong person" row is kept too, so nothing is lost from the report.
3. **Groups are still named after the real person** — the encyclopedia-confirmed name wins over any typed variant.
4. **Only relatives and money/legacy words keep a post out of the person's group.** Everything else now counts as a duplicate of that person.
   - Still excluded — relatives: mother, mom, mum, father, dad, sister, brother, daughter, daughters, son, sons, child, children, kids, family, parents, siblings, cousin, nephew, niece, grandmother, grandfather, grandma, grandpa, widow, widower
   - Still excluded — money/legacy: estate, heir, heirs, inheritance, will, foundation, charity
   - No longer excluded, now grouped as duplicates: house, houses, home, mansion, car, cars, funeral, grave, death, died, die, dead, killer, murder, murderer, shooting, trial, lawsuit, album, albums, movie, movies, film, films, song, songs, tour, concert, book, books, show, series, episode, game, games, company, brand
5. **A free regroup pass over all 89,992 posts.** Because the keyword rules changed, every post is regrouped from scratch with the new rules so posts that were previously left out (Kate Upton's house, death, movie and song posts, and the Jordan/Jordon style variants) now appear in the right group. This pass uses no paid searches at all — it is pure matching.
6. **Then the name checking resumes** with the tighter paid rule; every remembered answer is reused, so already-answered names cost nothing.

Still report-only: nothing on the WordPress site is renamed, rewritten or deleted. The report keeps its current columns plus the group-person column and your uploaded 90-day traffic figures.

## Technical notes

- Migration: trim `v_blocked` in `public.name_audit_group_chunk` (and the mirrored `BLOCKED` set in the worker) to relatives + money/legacy only, dropping the property, death/legal and works/business tokens so those slugs group normally. Because grouping changes, the run re-enters the grouping/linking substeps before checking.
- `supabase/functions/name-audit/index.ts`
  - Add a `looksMisspelled()` gate before Stage C: require the key to be person-like, 2–4 tokens, not in a group (`groupSize <= 1`), no cached decision, and at least one token within edit distance 1–2 of a token in the encyclopedia's best search hit for that name (reuse the existing `wikiCheck` search candidates so no extra paid call is needed). Names failing the gate are marked done with a `clean` cache write.
  - After an accepted consensus suggestion, resolve the suggestion to its canonical key and `UPDATE name_audit_slug_keys SET canonical_key, canonical_name` for that job's rows with the wrong `person_key`, plus an alias row in `name_audit_aliases`, so the dupes pass emits the merged group.
  - Re-run `name_audit_dupes_chunk` for touched canonical keys (or re-enter the `dupes` substep at the end of `checking`) so merged groups appear as duplicate findings; keep 402-only exhaustion handling.
- `src/components/settings/NameAuditButton.tsx`: no CSV schema change; show "paid checks used" plus how many names were skipped as not-misspelled in the progress line.
- Regroup pass: new job row so the paused run's 21k findings and CSV stay downloadable; it replays `grouping` → `linking` (aliases, pool, canonicalize, fuzzy, dupes) over all 89,992 slugs with zero Searlo/LiteScrape calls, then enters `checking`, where the cache lookup (`nameaudit-v1` + `namefix-v4`) short-circuits every previously answered name.
- Settings panel gains the regroup step in the stage line so progress is visible during the free pass.
