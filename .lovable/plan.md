## Goal
Add a sticky site selector bar at the top of the "Your Topics" card so all sites are visible at once and the user can select/deselect every topic for a site with one click — without scrolling to find each site's section.

## Change (single file: `src/components/topics/Topics.tsx`)

Add a new row of site chips inside the `Your Topics` `CardHeader`, just under the existing Select All / Deselect / Delete buttons. One chip per site that has topics (plus "Unassigned" if any).

Each chip shows:
- Site name
- Topic count badge
- Selection state styling (filled when all of that site's topics are selected, outlined when none/partial)

Click behavior:
- If all topics for that site are already selected → deselect all of them
- Otherwise → select all of them (additive — doesn't clear other sites' selections)

This reuses the existing `selectAllTopicsForSite` / `deselectAllTopicsForSite` / `isAllSiteTopicsSelected` helpers, so the per-site sections below keep working unchanged.

### Layout
```text
Your Topics (1234)
[Select All] [Deselect] [Delete N Selected]
Sites:  [ Site A · 412 ]  [ Site B · 800 ]  [ Unassigned · 22 ]   ← new row
────────────────────────────────────────────
(scrollable per-site lists, unchanged)
```

The chip row uses `flex flex-wrap gap-2` so all sites are always visible regardless of viewport.

## Out of scope
- No changes to the per-site sections, pagination, bulk-add card, or store.
- No changes to template/prompt logic.
- No DB or edge function changes.

## Verification
- Open Topics tab with 2+ sites → both site chips visible at the top without scrolling.
- Click a site chip → all its topics get selected, "Delete N Selected" updates, per-site "Select Site" buttons reflect the new state.
- Click the chip again → its topics are deselected; other sites' selections remain.
