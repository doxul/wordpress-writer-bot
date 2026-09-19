# Three targeted fixes: Billie Eilish, Finneas duo, and winner picking

All three causes are confirmed in the code. Each fix is a small change in one place — no rebuild of the grouping or scoring system, and nothing on your site changes.

## 1. Non-person pages must not block the real biography

Confirmed in `wikiCheck`: the encyclopedia search for "billie eilish" returns up to three pages, and the song page "Bad Guy (Billie Eilish song)" passes the person test because its opening reads "is a song by American singer Billie Eilish". The loop then sees the title does not match and stops with `break`, so the actual "Billie Eilish" page is never looked at and the name comes back as unknown.

Fix — candidates are ranked by identity, not by whoever passes a loose test first:
1. Exact title match to the requested name.
2. A confirmed biography page for that same identity.
3. A close-spelling match on a confirmed biography page.
4. Any other person page, only if none of the above exist.

All returned candidates are checked; the `break` is gone. The "mentions a singer/actor" wording is no longer enough on its own to make a page a person — it must read as a biography of someone. Song, album, single, film, TV-series and discography pages are excluded as a safeguard on top of that. The bulk check and the per-name check share one person/non-person rule, so both paths agree.

## 2. "X and Y" pages with a one-word name

Confirmed in the report builder: the `-and-` rule requires two words on each side, so "finneas-and-billie-eilish-net-worth" is rejected (Finneas is one word) and the page falls into Billie Eilish's solo group.

Fix: allow one word on either side, but only when both sides read as names of people under the existing name logic — an ordinary title that happens to contain "and" does not become a two-people group. "Finneas and Billie Eilish", "Billie Eilish and Finneas", "Zendaya and Tom Holland" each become their own two-people group; a normal non-person title with "and" stays where it is. These groups never merge with, and never pull in, either person's solo pages.


## 3. The winner must be the verified correct spelling

Confirmed: the rarity penalty adds 400 points to any word within two letters of a word that appears three times more often anywhere on the site. "Billy" appears in ~204 unrelated pages and "Billie" in ~22, so the correct "Billie Eilish Net Worth" was penalised and the misspelling won.

Fix: the penalty is skipped whenever the spelling is the confirmed name for that group (from the encyclopedia check). Frequency is still used to break genuinely unresolved ties, but it can never beat a verified name.

## Re-check and rebuild

Only the small set of names these fixes affect is re-checked (Billie Eilish and the handful of similar unknown cases) — free encyclopedia checks only, no paid searches. Everything else in the existing scan data stays the source of truth.

The rebuilt report is then validated across the whole file, not just the two cases:
- no page in two groups
- no page unexpectedly dropped
- every group covers one subject
- two-people groups contain no solo page of either person
- no unexpected rise in single-page groups
- every group has a valid winner
- a verified spelling never loses to a more frequent misspelling
- group counts before and after compared, and every page that moved group listed

## Verification before I report back

- `billie-elish` resolves to Billie Eilish; `billie-elish-net-worth` sits inside the Billie Eilish group.
- `billy-eilish-net-worth` is not the winner; "Billie Eilish Net Worth" is.
- `finneas-and-billie-eilish-net-worth` is its own two-people group; Billie's solo pages stay in hers, Finneas's in his, and the duo pulls in neither.
- One-word-name cases (Zendaya and Tom Holland, Cher) group correctly, and a normal non-person title containing "and" does not become a person group.

I will not report the work as done if any full-dataset check fails.

## Delivery

- `cinenetworth-all-groups-v6.csv`
- `cinenetworth-all-groups-v6-colour-coded.xlsx` (same colours per group, winners bold)
- A summary: files and functions changed, the exact logic changed, before/after group counts, number of pages moved, any group affected beyond Billie Eilish and Finneas, and the full validation results.


## Technical notes

- `supabase/functions/name-audit/index.ts` → `wikiCheck`: remove the terminal `break`; extract one shared `isPersonPage(title, extract)` helper used by both `wikiCheck` and `wikiBulkExact` — requires a biography opening (`born`/`is an?`/`was an?` about the subject itself) and rejects work pages (title disambiguators `(song|album|single|EP|film|TV series|soundtrack|tour|discography)` and openings `is a song/single/album/film/television…`, `is a song by`). Candidates are then ranked: exact title key → `tokensSamePerson` → other person pages, replacing first-hit-wins.
- `/tmp/rep/build_report_v5.py` → `duo_key`: separator branch drops the `len(...) >= 2` conditions and instead requires each side to pass the existing person-name test (`all_person_keys` membership or a valid `key_of` name shape); `rarity_penalty` returns 0 when the member key matches the group's verified name key.

- Re-check: clear `done_at` for the affected `name_audit_names` rows of job `197fda28-213d-449e-aa8a-8552304ae7a6` and let the existing worker finish them, as done for the earlier v6 pass.
- Builder copied to `/tmp/rep/build_report_v6.py`; assertions run before writing; report-only throughout.
