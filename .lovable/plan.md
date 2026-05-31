# Fix: Site button (e.g. recipe rummage) not selecting on click

## Root cause

In `src/components/topics/Topics.tsx`, each site chip in the Sites row calls `selectAllTopicsForSite(siteId)`, which only iterates over `topicsBySite[siteId]` — the in-memory slice. Sites outside the initial preview slice (like recipe rummage) have an empty array there, so the click is a no-op even though the badge shows a non-zero total. Clicking again still does nothing because `isAllSiteTopicsSelected` returns false (length 0).

Currently the only way to load those topics is the per-site "Load topics" button inside the site's group below.

## Change

Update the site chip click handler in `Topics.tsx` only:

1. When the chip is clicked and `topicsBySite[siteId]` is empty but `topicCountsBySite[siteId] > 0`, first call `loadTopicsForSite(siteId, 0, 100)` (already imported). Show the existing `Loader2` spinner on that chip while loading by reusing/adding a small `loadingSelectSiteId` state.
2. After the load resolves, call `selectAllTopicsForSite(siteId)` so the user gets the intended "click to select all loaded" behavior.
3. If topics are already loaded, keep current toggle behavior (select all ↔ deselect all).
4. Disable the chip while loading to prevent double clicks.

No store, schema, or other component changes. Pure UX fix scoped to the Sites chip row in `Topics.tsx`.

## Validation

- Click recipe rummage chip: topics load, chip turns to selected state, count badge stays as `remaining / total`.
- Click again: deselects (current behavior).
- cinenetworth and other already-loaded sites behave exactly as today.
