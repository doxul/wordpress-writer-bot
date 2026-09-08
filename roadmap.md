
## Mistral batch mode for bulk generate (2026-09-04)
- [ ] Batch toggle in Bulk Generate, Mistral batch API (50% rate), 3-phase run
- [ ] Test run: 13 CineNetWorth topics, batch ON, publish straight to WordPress
- [ ] Confirm batch rate applied + layout intact, report tokens/USD

## Name audit search provider swap (2026-09-08)
- [x] Speed up name audit (parallel workers, bulk encyclopedia lookups)
- [x] Add LiteScrape API key + use it instead of Searlo for the audit's paid checks
- [x] Test ~500 names on LiteScrape: works, accurate, ~15-20s/search, safe at ~12 in flight
- [ ] Tighten consensus so non-person page titles (TV shows, games) are never suggested
