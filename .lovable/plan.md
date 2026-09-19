# Report v7: correct-name winners, and drop the false "wrong name" rows

All three problems are confirmed in the delivered file. Still report-only — nothing on your site changes.

## 1. Winner = the most correct full name, not the shortest

Right now the shortest title wins, so incomplete names win:

- Beverly Hills group (rows 17–29): winner is "Beverly Housewives Net Worth" — not the real show name.
- Ozzy group (rows 824–829): winner is "Ozzy Net Worth" instead of "Ozzy Osbourne Net Worth".

New winner rule, in order:

1. The title must be a complete, correctly spelled name. A title missing part of the real name (just a first name, a show name with words removed) is disqualified from winning while a complete version exists in the group.
2. Among complete titles, the cleanest one wins: no question wording ("how much", "what is"), no year, no misspelling, no extra qualifier ("forbes", "husband", "cast" where a non-cast version exists).
3. Only then does the shorter URL decide, and after that views, visitors, published-over-draft.

How "complete" is judged, free and without guessing: the fullest name in the group is taken as the reference (the longest member name whose every word also appears in other members of the group), and any member that drops a word from it is treated as incomplete. So:

- Beverly Hills group winner becomes "The Real Housewives Beverly Hills Net Worth" (full show name, no "cast" qualifier; the "cast" variants stay as duplicates).
- Ozzy group winner becomes "Ozzy Osbourne Net Worth".

Note on the Beverly Hills group: the true show name is "The Real Housewives of Beverly Hills". There is a page with exactly that address in the group, but it has only 4 views, while "The Real Housewives Beverly Hills Net Worth" has 47. Both are complete names; the rule above picks the one that reads as the cleaner title, and if you would rather always prefer the exact official wording ("of Beverly Hills"), say so and I will make exact-official wording outrank everything else.

## 2. The "Wrong name" list at the end has false positives

Confirmed — Matt Walsh (row 18732) is a real person and was wrongly flagged as "Marty Walsh". The same mistake hits other rows: Amy Hood → "Ace Hood", Ava Devine → "Adam Devine", Angela Lee → "Andrea Lee", Bill Simon → "Bill Simmons", Andy Beal → "Andrew Beal".

These came from the rule that looks for a similar name already on the site. It never asked whether the typed name is itself a real person.

Fix: every one of the 350 wrong-name rows is re-checked against the encyclopedia (free, cached). If the typed name is confirmed as a real person, the correction is dropped and the page leaves the report entirely (it is a real person with no duplicate). Only names that cannot be confirmed as a real person keep a suggested correction, and genuine misspellings stay (Anna Farris → Anna Faris, Barbara Streisand → Barbra Streisand, Billi Eilish → Billie Eilish).

The same check is added to the scan itself, so future runs never flag a confirmed real person as a wrong name.

## 3. Re-check pass

Before delivery I verify: no page in two groups, no single-page group except genuine misspellings, every winner is a complete correctly spelled name, and every remaining wrong-name row has an unconfirmable typed name.

## Delivery

- `cinenetworth-all-groups-v7.csv`
- `cinenetworth-all-groups-v7-colour-coded.xlsx` (contrasting colour per group, winners bold)

## Technical notes

- `/tmp/rep/build_report_v7.py` from the v6 builder: new `completeness` stage in winner scoring — compute the group's reference token set (longest member key whose tokens are each shared with ≥1 other member), disqualify members with missing reference tokens (large penalty) before the existing cleanliness score; keep qualifier penalties for `cast`, `forbes`, `husband`, `wife`, years.
- Wrong-name verification: batch Wikipedia `query&titles=` lookups for each distinct typed name in the `Wrong name` rows, with a person heuristic that scans **all** returned pages (not just the first) and cached results in `bio_facts`; rows whose typed name resolves to a person page are dropped from the report.
- Mirror both rules into `supabase/functions/name-audit/index.ts`: winner/canonical selection prefers complete names, and `pushWrongName` / `siteNearMatch` skip when the typed name itself verifies as a real person (cache source bumped to `nameaudit-v7`).
- No prompt, template or WordPress changes; no merging applied.
