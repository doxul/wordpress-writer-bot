# Top 3 Picks cards: shadow + bigger middle card

Only the "Our Top 3 Picks" section of the 3-best-products listicle changes. No other template is touched.

## What changes
- All 3 cards get a soft drop shadow so they lift off the page (slightly stronger shadow on hover).
- The middle card ("Best Overall") is about 8% larger than the two beside it, with a slightly deeper shadow, and the side cards line up vertically centred around it.
- Hover grow (105%) stays; the middle card grows from its larger size.
- On phones (swipe row) the middle card stays normal size so it doesn't get cut off, but keeps its shadow.
- Applies to new posts only; existing posts are unchanged.

## Technical details
- File: `supabase/functions/generate-post/listicle-top3.ts`, `buildTop3Section` only.
- Card inline style: add `box-shadow:0 6px 18px rgba(0,0,0,.10)`.
- CSS: `.top3-row{align-items:center;padding:24px 12px}`; `.top3-best{transform:scale(1.08);z-index:1;box-shadow:0 10px 28px rgba(0,0,0,.16)}`; `.top3-best:hover{transform:scale(1.13)}`; mobile media query resets `.top3-best` transform to none.
- Run existing listicle-top3 tests, deploy generate-post, make one private test post to verify.
