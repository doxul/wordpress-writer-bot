## Main Street Ingredients and Sweet Stuff remaining topics
- [x] Fix skipped duplicate batch rows and prevent zero-overlap cursor advancement; 18 tests passed and deployed without changing templates.
- [x] Resume both existing runs from their first unhandled topic, preserving paid outputs; verified signed-in Bulk page and new 4,000-request hybrid batches for each run. Both running, waiting on DeepInfra; new WordPress publishing awaits batch completion.

## Sweet Stuff Candy and Hollys batch recovery
- [x] Paginate batch-topic overlap, assembly and carry reads; 13 tests passed and deployed without changing generation.
- [x] Remove only false safety-guard failures, restore unprocessed cursor positions, reopen saved paid windows and resume both existing jobs; verified completed totals advanced from 1,261 to 1,268 and 923 to 925.

## Seal Beach bulk topics
- [x] Load selected website topics independently of the global preview; verified all 4,778 Seal Beach topics appear in the signed-in Bulk page without starting a run (7 tests passed).

## Fresh CineNetWorth active-post scan
- [x] Compile and validate the completed duplicate/typo and full-body quality reports as color-coded Excel and CSV files; retain original findings and mark identity conflicts for review.
- [x] Optimize the stalled canonicalization safeguard, resume the existing scan, and verify durable cursor movement without changing WordPress.
- [x] Fetch only live published/scheduled posts, reuse conservative duplicate/name rules, and start a fresh report-only run.
- [x] Check titles, slugs and full bodies for empty/stub content, nonsense, off-topic material and subject mismatches; test safeguards.
- [x] Verify saved scope and completed scans; keep WordPress unchanged. Reports delivered 22 October 2026.

## Selected topic downloads
- [x] Add CSV and Excel downloads beside bulk delete; export whole websites or selected topics without modifying them.
- [x] Verify both downloads using selected live topics; test CSV escaping and spreadsheet safety.

## Power Net Worth slug sync
- [x] Update request headers and canonical host; stop endless failed retries; pass three request tests and deploy.
- [ ] Restart Power Net Worth sync and verify live imports — blocked by missing authorized preview session; user must sign in and click Sync slugs from WordPress.

## Automatic DeepInfra fallback
- [x] Retry empty or unreadable DeepInfra recipe results through normal DeepSeek; preserve valid batch recipes.
- [x] Test and deploy fallback, verify on the current job.


## DeepSeek batch via DeepInfra (2026-10-16)
- [x] Topics tab: dedupe within the pasted list too
- [x] 500-recipe batch file prepared
- [ ] Send batch to DeepInfra, collect results, add photos, publish to WordPress (needs DEEPINFRA_API_KEY)

## Mistral batch mode for bulk generate (2026-09-04)
- [ ] Batch toggle in Bulk Generate, Mistral batch API (50% rate), 3-phase run
- [ ] Test run: 13 CineNetWorth topics, batch ON, publish straight to WordPress
- [ ] Confirm batch rate applied + layout intact, report tokens/USD

## Name audit search provider swap (2026-09-08)
- [x] Speed up name audit (parallel workers, bulk encyclopedia lookups)
- [x] Add LiteScrape API key + use it instead of Searlo for the audit's paid checks
- [x] Test ~500 names on LiteScrape: works, accurate, ~15-20s/search, safe at ~12 in flight
- [ ] Tighten consensus so non-person page titles (TV shows, games) are never suggested
