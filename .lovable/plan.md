# Rebuild the group report (v5): right groups, right winners, no singles

All five problems are confirmed in the delivered file. Fixes below; still report-only — nothing on your site changes.

## 1. Topic pages lumped together (the "Actress With Highest Net Worth" group)

Rows 200–206 put seven different topics in one group — actress, actor, rapper, singer — because the name reduced to the single word "Highest" after filler stripping, so the subject word was thrown away.

Fix: for pages that are not about a named person, the subject word is part of the identity. Actress, actor, rapper, singer, athlete, chef, country singer, etc. each become their own group. Only wording variants of the same subject group together ("actor with highest net worth" = "actor with the highest net worth"). The same applies to "which actor/rapper/singer has the highest net worth" (rows 3016–3018).

## 2. Show / band pages split into singles (rows 10361–10365)

Confirmed: "Big Bang Actors", "Big Bang Cast", "Big Bang Theory Cast" and "Cast Of The Big Bang Theory" sit in three different groups plus several singles, even though they are the same page intent.

Fix: cast-type wording is treated as one intent — "X cast", "cast of X", "cast of the X", "X actors" all group under the show. So the Big Bang Theory cast pages become one group.

One correction to your note: not all of those rows are the TV show. "Big Bang Top Net Worth" and "Big Bang G Dragon Net Worth" are members of the Korean band BIGBANG, and "Big Bang Net Worth" is the band itself. Those stay separate from The Big Bang Theory — grouping them would be wrong. Band-member pages get their own person groups (T.O.P., G-Dragon).

## 3. Winner must be the shortest, most correct title

Right now the winner is whoever has the most views, which is why "The Macaulay Culkin Net Worth" (67 views) beat "Macaulay Culkin Net Worth" (59 views).

New winner rule, in order:
1. The cleanest title wins: plain "<Name> Net Worth" with no leading "the", "a", no question wording ("how much", "what is", "who is", "is", "does", "why", "how"), no year, no extra qualifier, no misspelling.
2. Among equally clean titles, the shorter URL wins.
3. Only if titles are equally clean and equally short do views, then visitors, then published-over-draft decide.

So row 409 becomes the winner for Macaulay Culkin, and every "how much / what is" style winner across the file is replaced by the clean name.

## 4. Two-people groups get a winner

Row 263 ("Jake Paul Vs Logan Paul") has no winner because two-people pages were all marked "Leave alone".

Fix: within a two-people group the same cleanest-title rule picks a winner (e.g. "Jake Paul Vs Logan Paul Net Worth" over "Logan Paul Vs Jake Paul Net Worth"), the rest are marked as duplicates of it. These groups still never mix with either person's own pages.

## 5. Single pages leave the report

Any group that ends up with one page is dropped — the report is for duplicates. Exception: a page whose name is misspelled stays listed even if it is alone, because the name itself needs fixing; it is labelled "Wrong name — no duplicate".

## 6. Re-check pass

After rebuilding I check and report: no page in two groups, no group of size 1 (except wrong-name rows), every winner is the cleanest title in its group, every group's pages share one subject.

## Delivery

One file in two forms, same as before:
- `cinenetworth-all-groups-v5.csv`
- `cinenetworth-all-groups-v5-colour-coded.xlsx` (contrasting colour per group, winners bold)

## Technical notes

- New builder `/tmp/rep/build_report_v5.py` reading `name_audit_findings` + `name_audit_slug_keys` for job `197fda28-213d-449e-aa8a-8552304ae7a6`, traffic from the uploaded `pages-table_all_time.csv`.
- Grouping key for non-person pages: `topic:<subject-noun>|<normalised modifiers>`; subject nouns (actor/actress/rapper/singer/athlete/chef/…) are never dropped as filler and never merge across subjects. Cast synonyms (`cast of`, `cast`, `actors`, `members`) collapse to `cast`; `top`, and member names, do not.
- Winner scoring function: penalty points for leading article, question phrases, year tokens, extra qualifier tokens, misspelling flag; tie-break slug length, then views, visitors, status.
- Duo groups (`duo:a+b`) now elect a winner; individuals excluded from duo groups as already implemented.
- Groups with `size == 1` filtered out unless they carry a `misspelling`/`wrong_person` finding.
- Same rules mirrored into `supabase/functions/name-audit/index.ts` (subject-noun protection, cast synonyms, winner scoring, duo winner) so a future scan groups the same way; no rerun of the scan is needed for this report.
- Assertions run before writing; counts reported in chat.
