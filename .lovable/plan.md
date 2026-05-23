# Fix invalid Amazon `SearchIndex` values in listicle generation

## Problem

In the last two bulk jobs, every "garden / gardening / outdoor / plant lovers" topic failed with:

```
Amazon API 400 ValidationException:
"The value Garden provided in the request for SearchIndex is invalid."
```

Root cause: `pickSearchIndex()` in `supabase/functions/generate-post/index.ts` (line 276) maps garden/outdoor keywords to `'Garden'`, which is NOT a valid US PA-API SearchIndex. Amazon rejects the request → 0 products → LISTICLE-EMPTY → 3 retries fail → bulk job auto-pauses after 5 consecutive failures.

This is **not** PA-API throttling (the error message guesses wrong) and **not** related to the Mistral cost optimization.

## Fix (single file: `supabase/functions/generate-post/index.ts`)

### 1. Correct the bad mappings in `pickSearchIndex()` (line 265-282)

Replace invalid US SearchIndex values with valid ones from Amazon's official list:

- `'Garden'` → `'LawnAndGarden'` (valid US index for garden/outdoor/patio/plant topics)
- `'Fashion'` → keep (valid: `Fashion`)
- `'Beauty'` → keep (valid: `Beauty`)
- `'HealthPersonalCare'` → `'HealthPersonalCare'` is valid, keep
- `'GroceryAndGourmetFood'` → keep (valid)
- All others in the list are already valid US values.

Also widen the garden regex slightly so `outdoor` alone (without "garden") still maps correctly, since topics like "outdoor gifts for men" also failed.

### 2. Add a whitelist safety net

Add a `VALID_US_SEARCH_INDEXES` Set with the official PA-API US values. At the end of `pickSearchIndex()`, if the chosen value is somehow not in the whitelist, return `'All'` instead of letting a bad value reach Amazon. This prevents any future typo/mapping mistake from killing a whole bulk job.

### 3. Defensive guard in the Amazon call path

In `searchAmazon()` (`amazon-search/index.ts` line 99 + line 160), if `searchIndex` is not in the whitelist, coerce it to `'All'` and log a warning. Belt-and-braces — same Set imported or duplicated locally.

## What this does NOT change

- Listicle template, layout, prompts — untouched (locked).
- Mistral cost-optimization work from the previous step — untouched.
- Retry / auto-pause logic in `bulk-generate` — untouched.
- Any other category mapping that's already valid.

## Verification

1. Restart/resume the two auto-paused jobs (`fef73c2b…` and `0b326dd1…`) from the History UI.
2. Watch `generate-post` logs — should no longer see `InvalidParameterValue ... SearchIndex` for garden topics. Should see `Amazon SearchIndex selected: LawnAndGarden` and a non-zero `amazonPool`.
3. Confirm at least one previously-failed topic (e.g. "garden gifts for women") now produces a full 10-product listicle.

## Technical notes

- Valid US SearchIndex reference: https://webservices.amazon.com/paapi5/documentation/locale-reference/united-states.html#search-index
- Single edge function redeploy (`generate-post`, plus `amazon-search` if we add the defensive guard there).
- No DB migrations, no schema changes, no frontend changes.
