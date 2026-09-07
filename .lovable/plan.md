# Fix Laurent and Larry Bourgeois profile links

## Confirmed issue
- The current database copy for WordPress post **124161** contains no Profiles section and no Instagram, IMDb, or Wikipedia URL.
- The official Instagram URL is `https://www.instagram.com/officiallestwins/`, while the current safety check compares handles against the literal name “Laurent and Larry Bourgeois.” Because `officiallestwins` contains none of those name tokens, the valid account can be rejected unless multiple free engines independently return it.
- The fallback currently depends on an exact Wikipedia title discovered during classification and an IMDb name-suggestion lookup. For this duo, the public identity is **Les Twins**, so searching only the two full names can leave both fallback values empty even though Les Twins has valid IMDb and reference pages.

## Changes
1. **Recognize researched stage/group aliases**
   - Carry the verified alias **Les Twins** from free Wikipedia/Wikidata/official-site research into profile matching.
   - Accept a social account when its handle matches either the person name or a verified alias; do not weaken the lookalike protection for unrelated accounts.

2. **Make reference fallbacks reliable**
   - Resolve IMDb and Wikipedia using the canonical name plus verified aliases, not only the original topic text.
   - Use the free official website as an additional profile tile when available.
   - Guarantee that a real-person Profiles section contains at least one verified reference tile whenever a valid Wikipedia, IMDb, or official-site result exists.

3. **Repair the affected post in place**
   - Regenerate WordPress post **124161** without creating a duplicate.
   - Confirm the Profiles section includes the official Les Twins Instagram and at least IMDb or Wikipedia.

4. **Verify future posts**
   - Test duo/stage-name matching and the no-social fallback path.
   - Confirm the fix uses free sources first and does not increase paid search credits.

## Technical scope
- Update only the profile discovery/rendering logic in `generate-post`.
- Keep all article templates, prompts, article content, and the current paid-search budget unchanged.
