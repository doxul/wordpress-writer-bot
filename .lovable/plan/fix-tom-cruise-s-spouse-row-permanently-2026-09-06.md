# Fix Tom Cruise’s spouse row permanently

## Confirmed problem

The latest saved Tom Cruise post still renders **“Mimi Rogers, Nicole Kidman”**. Its diagnostics and persistent fact cache both show that this shortened value came from the AI refinement step, so Katie Holmes and all marriage years were lost.

The authoritative source currently contains all three marriages with dates:
- Mimi Rogers — 1987–1990
- Nicole Kidman — 1990–2001
- Katie Holmes — 2006–2012

The final canonical resolver can already retrieve these dated records, but it only replaces the existing spouse value when that value is empty or “Unknown.” Because the incomplete two-name list looks valid, the stronger three-name dated record is ignored.

## Fix

1. **Make authoritative spouse data win by completeness**
   - Compare the current spouse value with the canonical marriage records.
   - Replace the current value when the canonical result has marriage years, contains additional spouses, or otherwise preserves more verified information.
   - Never replace a dated, complete spouse value with a shorter or undated value.

2. **Protect the value through refinement and caching**
   - Keep the existing safeguard that stops AI refinement from downgrading canonical family values.
   - Save the corrected three-marriage value back to the fact cache so future runs do not restore the stale two-name list.
   - Record the final spouse source in diagnostics as the authoritative structured source.

3. **Repair the supplied post in place**
   - Regenerate and republish the Tom Cruise post at the supplied URL without creating another duplicate.
   - Confirm its At-a-Glance spouse row displays: `Mimi Rogers (m. 1987–1990), Nicole Kidman (m. 1990–2001), Katie Holmes (m. 2006–2012)`.

## Scope

Only spouse precedence, the stale cached spouse value, and the supplied Tom Cruise post are changed. Templates, article text structure, other family fields, research order, and paid-search usage remain untouched.

## Verification

- Generate Tom Cruise twice and confirm both runs retain all three dated marriages.
- Check the saved diagnostics and fact cache show the authoritative source and complete value.
- Open the supplied live post and verify the corrected spouse row appears without changing the rest of the At-a-Glance layout.
