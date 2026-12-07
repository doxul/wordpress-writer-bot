# Add the featured-pick rating everywhere

## What changes
- The featured product in the middle Top 3 card will show **9.5/10**, in the same pink score style and position as the neighboring cards.
- New featured picks get the score automatically.
- Every saved Creator Connections post will be updated through the existing backup-and-verify flow, so product placement, short names, affiliate tags, URLs, and other article content stay intact.
- The update will cover all eligible saved posts, not only the visible history page, and report any posts WordPress could not confirm.

## Technical details
- Update only `creator-insert/content.ts`; locked generation templates remain untouched.
- Add focused placement tests proving the featured card has exactly one 9.5/10 score and all three cards remain.
- Deploy `creator-insert`, then run the existing `reposition` action for every applied insertion with an authorized session.
- Verify a live Browens post reads back with one featured pick, the short title, and the new score.
