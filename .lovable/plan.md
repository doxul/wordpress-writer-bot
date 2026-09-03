# Why the DC Curry Post Has No Image — and How to Fix It

## What I verified

The URL you sent (`/dc-curry-net-worth/`) now 301-redirects to the homepage, so that WordPress post no longer exists. The newest DC Curry record in the database (WP id 121464, generated 18:33 UTC) has:

- `featured_image_url` = empty
- `error` = "published without image: image search returned no result"
- `image_diag.chosen_tier` = `none`, `chosen_delivery` = empty

So this is not a delivery/proxy problem this time. Nothing was ever selected.

## The actual cause

The diagnostics show the pipeline worked hard and then correctly rejected everything:

- 34 candidates seen, only 3 passed the pre-filters, 5 reached vision, all 5 were rejected.
- Every rejection is a text/format violation, not a wrong person — vision even confirmed the identity as Don "DC" Curry in 4 of 5 cases:
  - 3 YouTube `maxresdefault` thumbnails — "large text overlays, social media handles, and logos", one a collage with a channel watermark.
  - A consequence.net tour poster — vertical, tour dates, text.
  - A happeningnext event banner — vertical poster, logos, collage.

DC Curry is a stand-up comedian whose web image footprint is almost entirely YouTube thumbnails and tour/event posters. Those are exactly the classes we deliberately ban (text, watermarks, collages, portrait orientation). With no clean landscape press photo in the first 34 results, the selector correctly ends with nothing rather than publishing a poster.

Note: a clean, verified image does exist — `summitcomedy.com/.../Don-DC2.jpg`, 1920x1080, no text, loads both directly and through the proxy (I re-confirmed both return real JPEG bytes just now). It was found during the earlier manual repair but the search stage never surfaces it on its own, because the query set never reaches that host.

## Plan

### 1. Widen the candidate pool before giving up
When strict vision rejects every candidate and the tier would be `none`, run one extra round of free-search queries (Google/Bing/DDG) with press-photo-oriented phrasing — e.g. `"<name>" comedian photo`, `"<name>" headshot`, `"<name>" press photo`, `"<name>" stand up performing` — and deprioritise `i.ytimg.com` and known event/ticket hosts so real photos are not buried behind thumbnails. No Searlo calls; image search stays free.

### 2. Add a last-resort tier that still refuses posters
If the widened round also fails, allow the best landscape candidate whose only vision complaint is *minor* text (a small corner logo or credit line) — but keep hard-rejecting collages, tour posters, vertical images, and wrong-person picks. A slightly imperfect real photo beats no image; a tour poster does not.

### 3. Record why it ended empty
When the outcome is `none`, persist the reason bucket counts (`all_rejected_text`, `all_rejected_orientation`, `no_candidates`) into `image_diag` so an empty post explains itself without a log dig.

### 4. Verify
Re-generate the DC Curry topic alone and report: candidates seen, chosen tier, chosen URL and true dimensions, delivery mode (proxy vs direct), vision verdict, and Searlo credits (expected unchanged — the image pipeline spends none).

## Out of scope
Templates, prompts, layout, bio formats, the Searlo cascade, and Mistral batch work stay untouched. No AI image generation, no media uploads — hot-linking only, as locked. Existing published posts are not modified.

## Technical notes
Changes are confined to `searchFeaturedImage` (extra query round, host deprioritisation, new last-resort tier) and the diagnostics object in `supabase/functions/generate-post/index.ts`. The delivery gate and strict identity check added yesterday stay exactly as they are; the new tier runs after them and still passes through `checkImageDelivery`, so nothing can be published at a URL that does not render.
