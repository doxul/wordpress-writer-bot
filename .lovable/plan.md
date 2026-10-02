# Report v10: grammatical winners and corrected groups

Report only. Nothing on your site changes: no merges, redirects, renames or privacy changes. You review v10 before anything is applied.

## 1. Winner = the most grammatically correct, complete name (all three files)

Views stop deciding the winner. They only break ties between two equally clean titles.

Ranking, in order:
1. **Plain standard name wins first.** "[Full name] Net Worth" beats every variant. For example "Denzel Washington Net Worth" beats "How Much Denzel Washington Net Worth", "Rick Ross Net Worth" beats "The Rick Ross Net Worth", and "Kim Kardashian Net Worth" wins its group.
2. **Complete, grammatical phrasing.** Missing prepositions lose:
   - "Creator Of The Simpsons" > "Creator Of Simpsons" > "Creator The Simpsons"
   - "Friends Cast Net Worth" / "Cast Of Friends Net Worth" > "The Cast Friends Net Worth"
   - "Owner Of Chicago Bears" > "Owner Chicago Bears"
3. **Penalties** (biggest first): question wording ("How Much", "What Is", "Who Is"); a leading "The"/"A" in front of a person's name; a job title in front of the name ("Actor", "Rapper", "Pastor") when a plain version exists; years; misspellings; extra words like "salary", "forbes", "husband".
4. Next comes the shorter address, then views, visitors, and published over draft.

Group names change too. Each group is named after its winner: "Denzel Washington", not "How Much Denzel Washington".

This applies to every group in all three files. All 21+ question-word winners and the 2,900+ groups where views chose the winner are re-scored.

## 2. People file fixes

- **Show pages leave the creator group.** "The Simpsons Net Worth" and "Simpsons Net Worth" form their own show group. "Creator Of The Simpsons" keeps its own group.
- **Two-person pages leave solo groups.** "Pete Davidson Kim Kardashian Net Worth" is removed from the Kim Kardashian group. It names two people even without "and", so a page naming two people who each have their own page counts as a two-people page. It is the only page of its kind, so it drops out of the report.
- The whole file is checked for the same pattern: name + name with no separator.

## 3. Two-people file fixes

- **Nicknames and partial names are merged into one couple group:**
  - Ben Affleck And Jennifer Lopez + Ben Affleck And Jlo: one 4-page group, winner "Ben Affleck And Jennifer Lopez Net Worth"
  - Spencer And Heidi Pratt + Spencer Pratt And Heidi Montag
  - Tom Brady And Gisele + Tom Brady And Gisele Bundchen
  - Harry And Meghan + Meghan Markle And Prince Harry
  - Amy And Tammy + Tammy And Amy Slaton
  - A small nickname list (Jlo, Kimye, Bennifer and similar) plus the "first name only on one side" rule catches the rest.
- **Shows move out:** "Secret Lives Of Mormon Wives Cast" goes to the shows file.
- **Solo reality stars move out:** 90 Day Fiance Bilal, Adnan, Gino, Tigerlily and Evelyn (Basketball Wives) go to People, filed under their own names.
- **Relative pages with no partner** ("Wife Alec Baldwin" style) leave this file unless there is a real duplicate of them.

## 4. Shows, companies and topics file fixes

- **Cast members are split from show groups:** Karen Huger, Austen Kroll, Patricia Altschul, Jerry Seinfeld and Salem Khammas move to People. Show pages ("Real Housewives Of Potomac Net Worth" etc.) keep their own show group and can't redirect to a person.
- **A company or team is kept apart from its CEO, owner or author:** Bank Of America vs its CEO; Chicago Bears vs its owner; Harry Potter (franchise) vs its cast vs its author. The same split applies to Barstool Sports, Boston Celtics, Buffalo Bills, Denver Broncos, Epic Games, Liquid Death and Wawa.
- **Couples move to the two-people file:** Mark And Kelly, Chip And Jo, Venus And Serena, Stacey And Darcey. Solo pages inside them (Kelly Ripa Salary, Kim Biermann) go to those people's own groups in People.
- **Cast winner grammar:** "Friends Cast Net Worth" wins its group.

## 5. Final cleanup and checks before delivery

- Every group left with only 1 page is dropped from all files.
- No page appears in two groups or two files.
- Each of your yellow-highlighted rows is re-checked one by one against the new result.
- Spot checks: Denzel Washington, Creator Of The Simpsons, Kim Kardashian, Ben Affleck & Jennifer Lopez, Karen Huger, Friends Cast, Key Upton still under Kate Upton.
- I report the new page and group counts for each file, plus how many winners changed.

## Delivery

- `cinenetworth-people-v10-colour-coded.xlsx` + CSV
- `cinenetworth-two-people-v10-colour-coded.xlsx` + CSV
- `cinenetworth-shows-topics-v10-colour-coded.xlsx` + CSV

Formatting stays the same: a contrasting colour per group, bold winners, clickable links, frozen header and filters.

## Technical notes

- Rebuild from `/tmp/rep/slugs.csv` + `findings.csv` with a new `build_report_v10.py`, using the v9 grouping as the base. New `grammar_score()` replaces view-led winner ranking: views are used only as a tiebreak.
- Two-people detection is extended to pages with no separator, where the key splits into two person keys that each exist on the site. A nickname alias map is added for couples, and couple keys are normalised by person set.
- Entity/role split: tokens like ceo/owner/founder/creator/author/president create a `role:` key separate from the entity key. Show-member pages (show + person name) are routed to the person.
- Reclassify the files after regrouping, then assert there are no singletons and no duplicate URLs. Reuse `xl8.py` styling.
- The live scan (`name-audit`) gets the same winner/duo rules only after you approve v10.
