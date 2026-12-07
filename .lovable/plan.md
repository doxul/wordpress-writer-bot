# Featured pick placement and selecting saved "ready" posts

## What changes for you
1. **Posts with a Top 3 box** (like Gift Ideas For 25-Year-Old Man): the creator product goes into the **middle card** of the Top 3 box, with the same card style (image, name, Buy on Amazon button with the site's own tag). The original middle product is moved out of the box, not deleted — it stays in the full list below. The paragraph above the box is left untouched.
2. **Posts without a Top 3 box**: the creator product is added as the **first product in the list** (just before the current #1), styled like the post's other product cards, instead of above the intro paragraph.
3. **Already-updated posts** (shown as "applied"): a new "Move pick to new position" option rewrites only the pick's placement on selected applied posts, using the saved backup, so nothing is added twice.
4. **"Ready" posts in Backups & update history become selectable**: each ready (and failed) row gets a checkbox, plus "Select all ready" for the current page, so "Add featured pick" works on them even after leaving or reloading the page — not only on posts from the scan you just ran.
5. The same placement rules apply to every selected post on every site.

## Technical details
- `creator-insert/content.ts`: replace `prependPick` with `placePick`:
  - detect `.top3-row` with its `.top3-card` children; swap the 2nd card's inner product (title, image, link) for the creator product, keep its badge/wrapper styling, add the `creator-featured:<id>` marker inside it.
  - otherwise insert a card matching the first `product-block-flex` / `product-card` / `l27-card` block directly before it, on a Gutenberg block boundary; fall back to the old position only if no product list exists.
  - keep the duplicate-ASIN and one-pick-per-post guards.
- `restore` keeps working from `original_content`; a "reposition" action rebuilds from `original_content` with `placePick` and uses the existing write + read-back flow.
- `CreatorTrafficInsertions.tsx`: checkboxes on history rows with status ready/failed sharing the existing `selected` set; select-all-ready button; Add featured pick runs over them in order with progress/stop.
- Tests in `flow.test.ts`/new `content.test.ts`: middle-card placement in a top3 post, first-in-list placement without top3, no double insert, reposition of an applied post.
