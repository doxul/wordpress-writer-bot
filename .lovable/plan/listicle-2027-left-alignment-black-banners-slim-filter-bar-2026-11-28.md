# Listicle 2027: left alignment, black banners, slim filter bar

Only the "listicle template 2027" layout changes. Nothing else changes.

## Changes
1. **Left-aligned product block**: the product title, image, Buy on Amazon button, dotted line and pills row all line up on the left edge of the card, in one neat column. Nothing is centered anymore. The description and pros/cons are already left-aligned and stay that way.
2. **Top 3 banners like GiftLab**: a solid black label with white bold text ("Most Gifted", "Best Bang For Your Buck", "Fun For Anyone"). It sits on the card's top-left edge, slightly overlapping the border like a tab, with square corners. It no longer uses the brand color. The brand color stays on the button, stars, filled $ signs and the selected filters.
3. **Filter bar instead of a box**: one slim horizontal bar, about one row high, with a light border and a small rounded corner.
   - PRICE, TAGS and SORT BY become compact dropdown-style pill groups, all on one line.
   - Search sits at the right end of the same line.
   - On phones the bar scrolls sideways instead of stacking into a tall box.
   - Filtering and sorting work exactly as now.

## Technical details
- Edits only in `supabase/functions/generate-post/listicle-2027.ts`:
  - Card markup and CSS: `text-align:left`; `.l27-imgbox` uses `justify-content:flex-start`; `.l27-pills` uses `justify-content:flex-start`.
  - `.l27-banner span`: `#111`/`#fff`, square corners, negative top offset.
  - The filter bar becomes a single flex row with `<select>` controls (price, tag, sort) plus search. The inline script listens to `change` on the selects. The labels stay in uppercase small text.
- Update the existing tests if they check markup. Deploy `generate-post` and check a sample render with a screenshot.

## Note
Your example post at qtpiegifts.com currently shows "page not found" to the public, probably because it's private. Posts that already exist keep the old layout. The changes apply to posts generated after this.
