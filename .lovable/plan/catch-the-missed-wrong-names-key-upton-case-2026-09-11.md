# Catch the missed wrong names (Key Upton case)

## What went wrong with "Key Upton Net Worth"

The post is on the site (ID 126045, scheduled) and it *was* included in the last scan — it just came out labelled "clean", so it never appeared in the 25,075-row report.

Two reasons, both confirmed:

1. **The similarity rule was too strict.** A name only counted as a possible misspelling when the odd word was 1 or 2 letters away from the real name. "Key" is 3 letters away from "Kate" and ends in a different letter, so the rule rejected it — even though the rest of the name ("Upton") matched a person the site already has an article about.
2. **The answer was remembered.** "Key Upton" was stored as "clean" in the name memory during an earlier run, so later runs reused that answer instead of looking again.

For context, the last run deliberately did not pay to check 8,408 names for exactly this reason ("didn't look misspelled enough"), and 60,930 names carry a remembered "clean" answer. Key Upton sits in that pool, and so do the other misses.

## How many others are there

There is no way to know the exact number without re-checking, and a rough letter-distance count is useless (Jay Adams vs Jay Adkins are two real people, 3 letters apart). What we can say is which names are at risk: the 8,408 that were skipped, plus the remembered "clean" answers that came from the same lenient rule. The re-check below settles all of them and the report will give you the real number.

## The fix

**Step 1 — a free lookalike pass over the whole site (no credits).**
For every name, compare it against the other names on your own site. When the rest of the name matches exactly, one word differs, and the other version is a confirmed real person (Kate Upton), the odd one out is flagged as a wrong name and joined to that person's group. This catches the Key Upton case with zero credits, and it also catches cases where the difference is 3 or 4 letters.

**Step 2 — free encyclopedia re-check.** Names with no site lookalike get a fresh Wikipedia lookup in bulk (free), which also refreshes the stale "clean" answers.

**Step 3 — paid search for whatever is still unresolved, no cap.** Only names that neither the site nor the encyclopedia can settle get a paid search, as you approved. Every answer is written to memory so no name is ever paid for twice, and answers already in memory are reused.

The relaxed rule also goes into the writer, so future posts like "Key Upton" get corrected to Kate Upton and skipped as a duplicate before they are ever written.

## What you get

- A new CSV: newly found wrong names and the duplicate groups they belong to, with titles, URLs, post IDs, status, suggested correct name, confidence, evidence, and the traffic figures from your all-time analytics file.
- Progress in Settings while it runs: names done, remaining, paid searches used, newly found.
- Nothing is changed on WordPress by the scan. After you review the CSV, I run the private-and-redirect merge on the new groups only, in batches, exactly as before.

## Technical notes

- Reuse `name-audit` (`supabase/functions/name-audit/index.ts`) with a new stage that runs before the encyclopedia stage: a site-internal lookalike pass built from `name_audit_slug_keys` / `name_audit_key_pool`, matching on same-remainder + one differing token (Damerau distance up to 4, minimum token length 3), accepted only when the counterpart key is encyclopedia-confirmed. Accepted rows become `misspelling` findings and are merged into the counterpart's canonical group via `name_audit_aliases`.
- Widen `looksMisspelled()` to allow distance up to 4 on the single differing token when the remaining tokens match exactly and the name itself has no person page; keep the existing anti-false-positive guards in `acceptSuggestion()` (no self-matches, no surname-only, no product titles, must share a token).
- Bump the cache source to `nameaudit-v2` so stale `clean` verdicts from `nameaudit-v1` are re-evaluated once, then reused.
- Port the same widened rule into `supabase/functions/generate-post/index.ts` (`namefix`) and the duplicate check in `bulk-generate`.
- New scan job runs over all 89,992 cached slugs; the previous report and merge history stay untouched.
- Merge step reuses the existing `post-merge` worker, `pages-table_all_time.csv` for winners, spouse/relative and money-amount exclusions unchanged, and skips groups already merged.
