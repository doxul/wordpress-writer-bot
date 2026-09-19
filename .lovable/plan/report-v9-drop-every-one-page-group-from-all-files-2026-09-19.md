# Report v9 — drop every one-page group from all files

## Goal
The report exists only to find duplicates. Any group containing a single page
is removed from every output file — including "Wrong name" rows and
"Two people" groups.

## Change to the builder
In `build_report_v8.py` (saved as the v9 run), the final filtering step changes:

- Before: singletons were dropped **except** rows labelled "Wrong name",
  "Two-people page", or "Correct name page".
- After: **every** group with fewer than 2 page rows is dropped, no exceptions.
  - A wrong-name page whose correct partner was pulled in (e.g. Key Upton +
    Kate Upton) already has 2 rows and stays.
  - A lone wrong-name page with no duplicate and no correct partner on the
    site is dropped.
  - A lone two-people page (no duplicate of it exists) is dropped.

## Output
Rebuild the three split deliverables from the same v8 grouping (no grouping
rules change — only the final size filter):

- `cinenetworth-people-v9-colour-coded.xlsx` (+ CSV)
- `cinenetworth-two-people-v9-colour-coded.xlsx` (+ CSV)
- `cinenetworth-shows-topics-v9-colour-coded.xlsx` (+ CSV)

Same formatting as before: one contrasting colour per group, bold winner row,
bold header, clickable links, frozen header, filters.

## Verification before delivery
- Confirm zero groups with 1 row in all three files (script assertion).
- Spot-check that Key Upton still sits under Kate Upton (2-row group kept).
- Report the new page/group counts per file.

## Technical notes
- Only the singleton filter in the builder changes; grouping, winner scoring,
  and the live scan (`nameaudit-v7`) are untouched.
- Nothing on the site is modified — report-only, as before.
