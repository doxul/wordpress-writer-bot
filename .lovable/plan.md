# Site-scoped bulk select + delete on Topics tab

## Behavior

1. Clicking a site chip marks that **entire site** as fully selected — including unloaded topics — without needing to load all rows.
2. While a site is fully selected, the destructive button changes to **"Delete all N topics from <site>"** and calls `delete_all_topics_for_site(site_id)`, scoped to that site only. Other sites' topics are untouched.
3. Clicking the chip again deselects the whole site.
4. Per-topic checkbox selection (existing) still works for loaded slices; bulk delete in that mode still does per-id deletes as today.

## Changes (Topics.tsx only)

- Add state `fullySelectedSiteId: string | null`.
- Site chip click handler:
  - If `fullySelectedSiteId === siteId` → clear it (and clear per-id selections for that site).
  - Else → set `fullySelectedSiteId = siteId`, also call existing `selectAllTopicsForSite(siteId)` so the loaded slice shows checked rows. No need to load all pages.
  - Style: chip variant `default` when fully selected.
- Replace the top "Delete N Selected" button logic:
  - If `fullySelectedSiteId` is set → show `Delete all {remaining/total} topics from {siteName}`; on click, confirm, then call `deleteAllTopicsForSite(fullySelectedSiteId)` (already wired to `delete_all_topics_for_site` RPC), clear `fullySelectedSiteId` and per-id selection, toast result.
  - Else if `selectedTopicIds.size > 0` → keep existing per-id `handleBulkDelete`.
- "Deselect" button also clears `fullySelectedSiteId`.
- Keep existing per-site "Delete all (N)" button in each group header (already does the same thing for the per-group case) — unchanged.

## Validation

- Click recipe rummage chip with e.g. 1,200 topics → chip turns solid, top button reads "Delete all 1,200 topics from recipe rummage".
- Click delete → confirm → only recipe rummage topics removed; cinenetworth and others remain. Chip disappears (site no longer in visibleSiteIds).
- Click chip again to toggle off; per-id selection flow still works normally.

No DB or store changes; reuses existing `deleteAllTopicsForSite` action and `delete_all_topics_for_site` RPC.
