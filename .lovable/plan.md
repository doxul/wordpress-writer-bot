## Goal
Make featured-image search prefer recent (last ~1–2 years) photos for everyone, so famous-person posts like Tom Cruise / Jackie Chan don't end up with decades-old editorial shots.

## Root cause
In `supabase/functions/generate-post/index.ts → searchFeaturedImage` (lines ~1555–1688):

1. **Query order is wrong.** Solo/portrait queries (`"<name> portrait"`, `"<name> headshot"`, etc.) run BEFORE the recent-year queries. The first 6 on-subject, non-group, non-"old" hits win — so a 2010 "Tom Cruise portrait" gets picked before the recency pass ever runs.
2. **`isOldImage` only catches URLs that literally contain a 4-digit year token <2021 in the path.** Most CDN URLs (Wikimedia, Getty, Alamy, IMDb, etc.) don't encode the year, so old photos pass straight through as "fresh".
3. **No date filter is sent to Google / Bing / DDG.** All three engines support a "past year" filter that would deprioritize old results at the source, but we're not using any of them. Google Images: `tbs=qdr:y`. Bing Images: `qft=+filterui:age-lt43200`. DDG: `df=y` on the i.js endpoint.

So today the function returns the FIRST on-subject solo image regardless of age.

## Implementation plan

1. **Add a `recent` flag to each image-source function:**
   - `searchGoogleImage(query, { recent?: boolean })` → appends `&tbs=qdr:y` (past year) when `recent`, falls back to `&tbs=qdr:y2` (past 2 years) on second pass.
   - `searchBingImage(query, { recent?: boolean })` → appends `&qft=+filterui:age-lt43200` (past year) when `recent`.
   - `searchDuckDuckGoImage(query, { recent?: boolean })` → adds `df=y` to the underlying DDG `i.js` request when `recent`.
   - Default `recent=false` so existing call sites (if any) are unaffected.

2. **Reorder queries in `searchFeaturedImage` and split into two ranked passes:**
   - **Pass A — Recent (date-filtered, year-qualified):** runs FIRST with `recent: true`.
     ```
     `${name} ${currentYear}`
     `${name} ${currentYear - 1}`
     `${name} ${currentYear} portrait`
     `${name} ${currentYear - 1} portrait`
     `${name} recent photo`
     `${name} latest photo`
     ```
   - **Pass B — Solo/baseline (no date filter):** runs only if Pass A returned fewer than the required number of fresh hits.
     ```
     `${name} portrait`
     `${name} headshot`
     `${name} solo photo`
     `${name} face close up`
     cleanQuery, `${cleanQuery} actor`, `${cleanQuery} celebrity`, `${cleanQuery} biography`
     ```
   - Keep the existing group-shot demotion and `freshHits` collection logic.

3. **Strengthen the "old image" detector** so we don't just rely on URL year tokens:
   - Continue rejecting URLs whose path encodes a year < `currentYear - 5`.
   - Additionally, when Pass A has produced at least one date-filtered hit, treat all Pass B hits as lower-priority — i.e. they only fill remaining alternate slots and never displace a Pass A hit at position 0.
   - Keep "old fallback" / "soft fallback" / "group fallback" tiers for last-resort behavior so we never regress to no image at all when only old photos exist.

4. **Tighten the `freshHits` early-exit:**
   - Lower the early-exit threshold from 6 to 3 hits within Pass A so we stop hammering DDG once we have enough recent options.
   - Pass A hits are always preferred over Pass B hits when assembling the final `[primary, ...alternates]` list returned via `_lastAlternates`.

5. **Logging for verification:**
   - Log `Image pass=A recent on-subject fresh (...)` vs `Image pass=B baseline on-subject fresh (...)` so the next regenerated post makes the source obvious in edge logs.
   - Log `Image chosen: pass=<A|B> url=<...>` at the end.

6. **Bump `BUILD_TAG`** and let the function redeploy.

7. **Verification:** Republish Tom Cruise and Jackie Chan via the existing publish flow and confirm the featured image URL changes to a 2025/2026-era photo. No template, frontend, or DB changes.

## Out of scope
- Listicle / Recipe / Joke / Fashion News featured-image flows are not touched.
- No change to the weserv.nl proxy, `hotlinked-featured` class, or HTML embedding.
- No subject-specific overrides.
