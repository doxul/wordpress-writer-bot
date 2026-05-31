# Topics tab: only show sites with topics + one-click delete-all per site

## Changes

### 1. Only render sites that have topics

In `src/components/topics/Topics.tsx`, change `visibleSiteIds` to only include sites where `topicCountsBySite[siteId] > 0` (plus `'unassigned'` if it has any). The "Sites:" filter row and the per-site groups will only show sites that actually have topics — cinenetworth still shows (48,285 topics), sites with zero won't.

### 2. Bring back one-click select/delete for an entire site

The old behavior worked because every topic was in memory; with the 2,000-row preview, "Select Site" can only check loaded rows. To restore true one-click bulk-delete:

- Add a Postgres helper `delete_all_topics_for_site(p_site_id uuid) RETURNS integer` (SECURITY DEFINER, EXECUTE granted to `authenticated`) that deletes every topic for the given site and returns the count deleted.
- Add a store action `deleteAllTopicsForSite(siteId)` that calls the RPC, refreshes counts via `loadTopicCounts`, and drops in-memory topics for that site.
- In the per-site group header, replace/augment the existing "Select Loaded / Deselect Site" pair with a destructive **"Delete all (N)"** button (with a confirm prompt) that triggers the action and toasts `Deleted N topics from <site>`. Keep "Select Loaded" for partial selections inside the loaded slice.

### 3. Validation

- Topics tab shows only sites with topics (cinenetworth + any other non-empty site).
- Each site group has a red "Delete all (N)" button; clicking it removes every topic for that site server-side, the badge drops to 0, and the site disappears from the list on next render.
- Existing "Match & remove published", bulk add slug-cache filter, and per-site "Load topics" behavior untouched.
- No schema changes beyond the new function. No changes to templates, generator, or other tabs.
