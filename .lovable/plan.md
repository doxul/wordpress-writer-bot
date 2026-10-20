# Fix missing Amazon photos on CandlesGuide (one post, then top 1,000)

## What I found on the Bath & Body Works post
- All 10 Amazon photos are in the post, every photo address works, and every Amazon link already has your tag `candlesguide-20`.
- The photos load, but they show up **0 pixels wide**. Each photo sits in a side-by-side product box. The photo's frame has no width set, so the box squeezes it down to nothing.
- So the photos and links are fine. Only the frame needs a fixed width.

## Step 1 — Fix this one post
- Give each product photo frame a fixed width (about 200px, shrinking on phones) so it can't be squeezed to zero.
- I won't change any text, headings, links, prices, or other layout on the post.
- Then I'll open the post in a browser to check that all 10 photos show.

## Step 2 — Scan the top 1,000 posts by Independent Analytics traffic
For each post I'll check every Amazon product box and sort it into one of these:
1. **Squeezed photo** (same problem as above): fix the frame width only.
2. **Broken or missing photo**: the photo address doesn't load, or a product box has no photo. I'll look up that product's real photo on Amazon using the product number (ASIN) already in its link, so it's the right product.
3. **Link missing your tag, or the tag is wrong**: add or correct `tag=candlesguide-20`. The product number stays the same.
4. **No problem found**: leave it alone.

If I can't confirm the right photo for a product (for example, Amazon no longer lists it), I'll skip it and list it in the report instead of guessing.

## Step 3 — Report
- You'll get a spreadsheet with: post, product, what was wrong, what changed, and anything skipped.
- Before each post is changed, I'll save a copy of the original so any change can be undone.

## Guarantees
- Only photo frames, photo addresses, and the affiliate tag change. Nothing else in the posts is touched.
- Post status, dates, titles, and redirects stay as they are.

## Technical details
- Site: candlesguide (`7cc7c69c-...`), updated through the WordPress REST API with stored credentials, edit context (raw content).
- Root cause: `<figure>` is a flex child with no width or basis, inside `display:flex`, and the `<img>` has `max-width:100%`, so the figure collapses to 0. Fix: add an inline `style="flex:0 0 200px;max-width:40%;margin:0"` to that figure only.
- Top 1,000: use the existing Independent Analytics traffic data for this site (post-traffic-sync / reader). If there's no traffic data for candlesguide yet, the first step is to sync it.
- Photo check: HEAD/GET each `m.media-amazon.com` URL. For replacements, use the existing amazon-search (PA-API) lookup by ASIN (GetItems) and fall back to the product page's main photo.
- Tag check: rewrite only `tag=` on amazon.com links. Leave `linkCode` and other parameters as they are.
- Runs in batches as a one-off maintenance job, with backups saved per post. No changes to the app or the generation templates (the listicle template stays locked).
