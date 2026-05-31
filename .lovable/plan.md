Sort all WordPress site names alphabetically (A-Z) everywhere they appear in the app.

**Scope:**
- Settings tab (Connected Sites list)
- Bulk Generator website dropdown
- Generate Form website dropdown
- Topics tab website dropdown
- Any other component that reads from the sites store

**How:**
Apply alphabetical sorting by `site.name` in `src/stores/appStore.ts` at the three store mutation points that set the `sites` array:
1. `setWordPressSites` — sorts the incoming array when loading from cloud on login.
2. `addWordPressSite` — inserts the new site then sorts the combined array.
3. `updateWordPressSite` — applies the update then sorts the array (handles renames that could change alphabetical position).

`removeWordPressSite` does not need changes because removing an item preserves relative order of the rest.

This single-store change propagates automatically to every dropdown and list in the UI. No individual components need editing.

**Topics/keywords order is untouched.** The sorting only applies to the `wordpress_sites` array. Topic arrays (`topics`) remain in their existing `sort_order` / `created_at` sequence.