# Split the v8 report into three colour-coded files

Same groups, same winners, same rules as the v8 report you just reviewed — only the delivery is split. Nothing on your site changes.

## The three files

1. **People** — groups about one named person (Kate Upton, Ozzy Osbourne, Barry Weiss, Da Brat), including the wrong-name rows filed under the correct person (Key Upton → Kate Upton).
2. **Two people** — groups where a page names two people together ("Jake Paul vs Logan Paul", "Finneas and Billie Eilish"), plus the relative groups (wife / husband / girlfriend / ex pages that have duplicates), since those are about a second person too.
3. **Shows, companies and topics** — TV show and cast groups (Storage Wars Cast, The Big Bang Theory Cast), bands, companies, and subject pages ("actress with highest net worth", "richest rapper").

Each file comes as a colour-coded Excel workbook: a contrasting colour per group, winner rows in bold, clickable page links, frozen header, filters. A plain CSV of each is included alongside.

## What stays the same

- Identical grouping, winner choice, row types, traffic numbers and proposed actions as v8 — no regrouping, no re-scan.
- Single-page groups still left out, except pages whose name is misspelled.
- Report-only: no renames, redirects, privacy changes or merges.

## How each group is sorted into a file

- Two people: groups built from an explicit "and / & / vs / versus / with" pairing, plus relative groups.
- Shows/companies/topics: the group has no personal name — its winner is a show, cast, band, company or subject page (cast wording, subject nouns like actor/actress/rapper/singer, or a title that matches no person).
- People: everything else.

I will report the group and page counts per file, and confirm every v8 row lands in exactly one of the three.

## Technical notes

- New `/tmp/rep/split_v8.py` reading the existing v8 rows (no rebuild of `build_report_v8.py`): classify each group by its stored key kind — `duo:`/`rel:` → two-people; `cast:`/show or subject-noun keys, or a winner key with no `all_person_keys` match → shows/topics; else people.
- Reuse `/tmp/rep/xl8.py` styling per output, parameterised by input rows and filename.
- Assert `sum(rows per file) == len(v8 rows)` and no group appearing in two files before writing.
- Deliver into Files: `cinenetworth-people-v8.xlsx` / `.csv`, `cinenetworth-two-people-v8.xlsx` / `.csv`, `cinenetworth-shows-topics-v8.xlsx` / `.csv`.
