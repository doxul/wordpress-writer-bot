# Two-people pages are dragging separate people into one group

## What is actually wrong

You are right on all three examples. I checked the data:

- Group 17 ("Logan Jake Paul") holds 15 pages: Logan Paul's own pages, Jake Paul's own pages, the "Jake Paul vs Logan Paul" comparison pages — and `paul-hogan-net-worth`, a completely different man, who became the winner only because he had the most views (21).
- "Rick Ross" holds 15 pages built around `50-cent-vs-rick-ross`, so 50 Cent's comparison pages and Rick Ross's own pages are in one group, and a comparison page is the winner.
- "Barack Michelle Obama" holds 12 pages: Barack's own pages, Michelle's own pages, and the couple pages, all in one group. Same for "Malia Obama Sasha".
- "Castillo Jake Paul" mixes Jake Paul's pages with Paul Jake Castillo, a different real person.

The cause is one rule: a page about **two people** ("A and B", "A vs B", "Logan Jake Paul") produces a three-word name, and that three-word name is then allowed to swallow the two-word names of each person separately. Once that happens the group is a bridge between unrelated people, and a mis-spelled outsider ("Hogan" one letter from "Logan") slips in too.

Scale: **499 groups / 1,655 pages** contain an "and/vs" two-person page, plus the same-surname duos like "Logan Jake Paul" and "Malia Obama Sasha".

## What I will change

1. **A two-people page never joins a person's group.** Any page naming two people — "A and B", "A vs B", or two given names sharing one surname ("Logan Jake Paul", "Malia and Sasha Obama") — goes into its own standalone group, exactly like couples pages today, marked "Leave alone". It can never be a winner and never pulls anyone in.
2. **Logan Paul and Jake Paul become their own groups.** Each brother keeps his own pages and mis-spellings (`logal-paul`, `logan-pual`, `logan-pauls`, `jake-pual`, `jake-oaul`). The combo pages ("jake-and-logan-paul", "logan-paul-vs-jake-paul", "jake-paul-vs-logan-paul") sit together in one "Jake Paul + Logan Paul" standalone group.
3. **Same for the others.** Barack Obama gets his own group, Michelle Obama hers, the couple pages theirs; Rick Ross his own, 50 Cent his own, the "50 Cent vs Rick Ross" pages theirs; Malia and Sasha likewise; Paul Jake Castillo separates from Jake Paul.
4. **A shorter name can no longer be absorbed into a longer one.** Only names with the same number of words may be matched, so "Paul Hogan" can never join "Logan Jake Paul", and reversed-order matching ("Paul Logan" = "Logan Paul") requires an exact reversal, not a reversal plus a typo — so Paul Hogan stays out.
5. **A winner must be the group's own person.** Any page whose name is not a confirmed variant of the group's person is dropped out of the group instead of winning it.
6. I will re-check the whole file for the same pattern after rebuilding, and report the counts: groups split, pages moved, and a check that no page sits in two groups.

Delivered as one file again, both plain and colour-coded, winners bold: `cinenetworth-all-groups-v4.csv` / `cinenetworth-all-groups-v4-colour-coded.xlsx`.

Still report-only — nothing on your site is touched.

## Technical notes

- Report rebuild (`/tmp/build_report_v3.py`) regroups from `name_audit_slug_keys` + `name_audit_findings` rather than trusting `group_key`: detect duo slugs (`-and-`, `-vs-`, `-versus-`, `&`, or 3-token key whose first two tokens are both given names sharing the trailing surname, both halves existing as standalone posts) and emit them as `duo:<a>+<b>` standalone groups; re-key remaining pages by their two-token person key; equal-token-count matching only; exact reversal only; drop any member failing `plausibleTypo`/`givenNameTypo` against the group's canonical name into its own group.
- Winner selection unchanged (views, visitors, published, shortest slug) but restricted to members that pass the canonical-name check and are not duo pages.
- `supabase/functions/name-audit/index.ts`: extend `isCouplePage` into a general `isDuoPage` (same-surname two-given-name form and `vs`/`versus` separators, not just couples), exclude duo keys from `personKey` grouping, and tighten `groupKeyOf`/canonical merging so a shorter key cannot merge into a longer one and reversal requires exact token equality. Mirror the duo exclusion in `name_audit_group_chunk` / `name_audit_dupes_chunk` so a future scan groups the same way. No rerun of the multi-day scan is needed for the report — the rules change applies to the next scan.
- Assertions before writing: no URL in two groups, no duo slug in a person group, every winner's name a confirmed variant of its group name.
