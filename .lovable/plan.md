# Three targeted fixes: Billie Eilish, Finneas duo, and winner picking

All three causes are confirmed in the code. Each fix is a small change in one place — no rebuild of the grouping or scoring system, and nothing on your site changes.

## 1. Non-person pages must not block the real biography

Confirmed in `wikiCheck`: the encyclopedia search for "billie eilish" returns up to three pages, and the song page "Bad Guy (Billie Eilish song)" passes the person test because its opening reads "is a song by American singer Billie Eilish". The loop then sees the title does not match and stops with `break`, so the actual "Billie Eilish" page is never looked at and the name comes back as unknown.

Fix:
- Drop the `break`; keep checking the remaining results until a real person page for the requested name is found or all results are exhausted.
- Reject pages that are clearly not a person before the person test: titles with a disambiguator such as "(… song)", "(album)", "(film)", "(TV series)", and openings that read "is a song/single/album/film/…" or "by <singer>". A description mentioning a singer no longer makes the page a person.
- When several results qualify, prefer an exact title match, then a close-spelling match, over any other person.

## 2. "X and Y" pages with a one-word name

Confirmed in the report builder: the `-and-` rule requires two words on each side, so "finneas-and-billie-eilish-net-worth" is rejected (Finneas is one word) and the page falls into Billie Eilish's solo group.

Fix: allow one word on either side. "Finneas and Billie Eilish", "Zendaya and Tom Holland", "Billie Eilish and Finneas" all become their own two-people group. These groups never merge with, and never pull in, either person's solo pages — the existing rule that keeps individuals out of two-people groups is untouched.

## 3. The winner must be the verified correct spelling

Confirmed: the rarity penalty adds 400 points to any word within two letters of a word that appears three times more often anywhere on the site. "Billy" appears in ~204 unrelated pages and "Billie" in ~22, so the correct "Billie Eilish Net Worth" was penalised and the misspelling won.

Fix: the penalty is skipped whenever the spelling is the confirmed name for that group (from the encyclopedia check). Frequency is still used to break genuinely unresolved ties, but it can never beat a verified name.

## Re-check and rebuild

- Only the small set of names these fixes affect is re-checked (Billie Eilish and the handful of similar unknown cases) — free encyclopedia checks only, no paid searches.
- The report is then rebuilt from the existing scan data and I re-run the existing checks: no page in two groups, no single-page groups except wrong-name rows, every winner the cleanest title in its group, every group one subject. I compare group counts before and after so any unintended change shows up.

## Verification before I report back

- `billie-elish` resolves to Billie Eilish; `billie-elish-net-worth` appears inside the Billie Eilish group.
- `billy-eilish-net-worth` is not the winner; "Billie Eilish Net Worth" is.
- `finneas-and-billie-eilish-net-worth` is its own two-people group; Billie's solo pages stay in her group and Finneas's in his.
- A one-word-name case such as Zendaya or Cher groups correctly.

## Delivery

- `cinenetworth-all-groups-v6.csv`
- `cinenetworth-all-groups-v6-colour-coded.xlsx` (same colours per group, winners bold)
- A short summary of the files and functions changed, the before/after counts, and any group that moved.

## Technical notes

- `supabase/functions/name-audit/index.ts` → `wikiCheck`: remove the terminal `break`, add a non-person title/opening filter (`/\((?:song|album|single|film|EP|TV series|soundtrack|tour)\)/i`, `/^\s*"?[^"]*"? is a (?:song|single|album|studio album|extended play|film|television)/i`), and rank candidates (exact title → `tokensSamePerson` → other persons) instead of first-hit-wins. `wikiBulkExact` gets the same non-person filter so the bulk path agrees with the per-name path.
- `/tmp/rep/build_report_v5.py` → `duo_key`: separator branch requires `ka and kb and ka != kb` only (drop the `len(...) >= 2` conditions); `rarity_penalty` returns 0 when the member key equals the group's verified name key.
- Re-check: clear `done_at` for the affected `name_audit_names` rows of job `197fda28-213d-449e-aa8a-8552304ae7a6` and let the existing worker finish them, as done for the earlier v6 pass.
- Builder copied to `/tmp/rep/build_report_v6.py`; assertions run before writing; report-only throughout.
