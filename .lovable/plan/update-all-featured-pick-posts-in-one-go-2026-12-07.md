# Update all featured-pick posts in one go

Right now there are 84 saved posts: 38 already updated (including Gift Ideas For 19-Year-Old Boy), 43 ready and 3 failed. The history list shows 25 per page, and the select buttons only pick posts on the page you're looking at.

## What changes for you
1. **"Select all ready (84)"-style buttons that cover every page**: "Select all ready & failed" (46 posts) and "Select all applied to fix" (38 posts) pick every matching post, not just the visible 25. Counts are shown on the buttons, with a "Clear selection" button next to them.
2. **One "Add featured pick" run handles everything selected**: ready/failed posts get the pick added in the middle Top 3 card (or first in the list) with the short product name. Applied posts get rebuilt from their backup with the new position and short name. Progress shows "Updating 12 / 84", and there's a stop button.
3. **The run continues past problems**: a slow or changed post is marked failed with its reason, and the run moves on to the next post. Failed posts can be retried with the same button.
4. When the run finishes, a summary says how many posts were updated, fixed and failed.

## Technical details
- `CreatorTrafficInsertions.tsx`: new query fetching `id,status` for all insertion rows the user can see (paged reads of 1000, ordered), used by the select-all buttons. Selected IDs carry their status, so `apply()` picks `apply` vs `reposition` without depending on the visible history page.
- The current loop already runs posts one by one, so no backend changes are needed. The `creator-insert` reposition/apply actions stay as they are.
- After you approve, I'll also run the update on the 38 applied posts myself if a signed-in session is available. Otherwise you click once.
