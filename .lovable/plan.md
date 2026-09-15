# Fix the couples groups in the report (and the related mistakes I found)

## What is wrong

You are right. Rows 167-185 are Gisele Bündchen's and Tom Brady's **own** pages, not couple pages.

What I confirmed in the data:

- Each couple record stores, alongside the couple page, a list of the two people's individual pages — that list exists only to mark those pages as protected from merging. The report file wrongly printed every one of those protected pages as a row of the couples group. That is **753 rows** across the file.
- Because of that, **520 page addresses appear in two different groups** — once in the couples group, once in the person's real group. Tom Brady's own group does exist (9 of his pages) and Gisele's too, so nothing is missing; the couples group is just padded with copies.
- The same pair is also listed twice, once in each order: "Brady Tom + Bundchen Gisele" and "Bundchen Gisele + Brady Tom". **72 of the 258 couples groups are mirrored duplicates** like this.
- Group names read back-to-front, because they come from an internal sorted key: "Brady Tom", "Kelly R", "Castillo Jake Paul", "Brady Ex Tom". Confusing, even though the grouping itself is correct.

## What I will change

Report file only — the scan results stay as they are, and nothing on your site is touched.

1. **A couples group contains only the couple pages.** The two people's own pages are removed from it; they stay in their own person groups where they belong. So "Tom Brady + Gisele Bündchen" will list just the actual couple pages (e.g. `tom-brady-and-gisele-bundchen-net-worth`, `tom-brady-gisele-bundchen-net-worth`, `gisele-bundchen-and-tom-brady-net-worth`, `gisele-bundchen-vs-tom-brady-net-worth`), all marked "Leave alone".
2. **One group per couple.** The mirrored A+B / B+A pairs are merged into a single group, so all four Brady/Bündchen couple pages sit together.
3. **No page listed twice.** Every address appears in exactly one group; I will verify the count of duplicated addresses is zero before handing the file over.
4. **Readable group names.** Each group is named after its winner page's real name in normal order — "Tom Brady", "R Kelly", "Jake Paul" — instead of the reversed internal key.
5. **Correct group sizes and winners** recalculated after the extra rows are dropped, using your all-time traffic file as before (most views, then visitors, then published, then shortest address).
6. Sorting stays the same: biggest groups first, each group's pages together, the winner first, and a corrected-name row (like Key Upton → Kate Upton) directly beside the person it belongs to.

Delivered as one file: `cinenetworth-all-groups-v2.csv`.

## Technical notes

- Rebuild from `/tmp/build_report.py`: for `finding_type='couple'` records, stop seeding `group_members` into the group; only the finding's own `slug` becomes a row.
- Normalise couple keys by sorting the two halves so `couple:a + b` and `couple:b + a` collapse to one group.
- Derive the display name from the winner slug (dashes to spaces, filler words such as "net worth", "how much is", "the" stripped, title-cased) with the canonical key as fallback.
- Assert `len(rows) == len(set(Page URL))` and that no couples group contains a slug that also appears in a person group before writing the output.
