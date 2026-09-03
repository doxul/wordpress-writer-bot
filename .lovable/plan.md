# Fix Missing and Blurry/Watermarked Featured Images

## What the data shows (verified)

Last bulk run (3 Sep 2026, 17:27–17:31 UTC), 11 posts:

- 6 posts stored no image and were published with `error = "published without image: image search returned no result"` — Tom Cruise, Jackie Chan, Rihanna, Shah Rukh Khan, plus DC Curry, Mamoudou Athie, Annie Monroe, Walter Wang.
- Shakira got: `media.gettyimages.com/id/452283510/photo/...?s=612x612&w=gi&k=...` — a Getty **comp preview**: 612x612, watermarked, from 2014. It is then upscaled to 1600px wide by the weserv proxy, which is exactly why it looks blurry.
- Les Twins got `i.mdel.net/i/db/2014/.../264406-800w.jpg` (also 2014, 800px).

Two separate root causes:

1. **Blurry/watermarked winner (confirmed).** The last-resort `oldFallback` tier returns its URL with **no vision check, no size check and no ratio check** at all. Getty comp URLs on `media.gettyimages.com` are also not in the reject list (only `gettyimages.com/detail` is), and `?s=612x612` small square previews are not filtered on that path. So a 2014 watermarked 612px square Getty comp wins the post.
2. **No image at all (cause not yet confirmed).** Every acceptance tier — fresh, group, soft, relaxed — requires a vision "ok". The vision helper returns `ok: false` for genuine rejections *and* for infrastructure problems (`vision-unavailable: http 429/5xx`, timeout, missing key) — the caller cannot tell them apart. The same topics did get images in the earlier 16:40 run, which points at flaky filtering/vision rather than a real absence of photos for people as photographed as Tom Cruise and Rihanna. The log window no longer holds the per-candidate lines for this run, so this stays a hypothesis until instrumented.

Note on cost: this whole pipeline uses Google/Bing/DuckDuckGo HTML scraping plus Lovable AI vision. **It spends zero Searlo credits**, so nothing here can increase Searlo usage.

## Plan

### 1. Record why each image decision happened (first step)
Persist a short per-post image diagnostic (candidates found, how many passed subject/probe filters, vision verdicts and their reasons, chosen tier) on the post row so the next run tells us the real reason instead of "no result". This is what makes cause 2 provable rather than guessed.

### 2. Stop treating "vision unavailable" as "image rejected"
Distinguish a real vision rejection from an infrastructure failure (non-200, timeout, missing key). On infrastructure failure: retry once, and if it still fails, accept the top-ranked candidate that already passed the hard probe (landscape, >=900px wide, sane ratio and file size) instead of discarding everything. A verified-large landscape photo is better than no image.

### 3. Make the last-resort tier safe instead of unchecked
`oldFallback` must go through the same probe and vision check as every other tier. If it cannot pass, publish without an image — but it must never bypass the checks.

### 4. Block watermarked stock comps properly
Reject the comp/preview hosts and patterns that carry embedded watermarks — `media.gettyimages.com`, Getty `?s=<n>x<n>` comp params, and the same style of preview URL on the other stock hosts — at the URL stage, before probing.

### 5. Add an actual sharpness guard
Reject a candidate whose real decoded width is smaller than the size we display it at, so the proxy never upscales a small file into a blurry hero. Concretely: require the true pixel width to be at least the rendered width, and drop candidates whose byte size is implausibly small for their claimed dimensions (a classic sign of a heavily recompressed thumbnail). Also stop trusting engine-supplied metadata dimensions alone when they look thumbnail-sized — probe the real bytes in that case.

### 6. Widen the candidate pool a little, at no Searlo cost
When the ranked pool is empty after filtering, run one extra baseline query per subject and allow DuckDuckGo alongside Google/Bing rather than only as a last resort. Search engine scraping is free; the only cost is a few seconds of wall time, which stays inside the current per-topic budget.

### 7. Verify
Re-run the same 11 topics and report: images per post before/after, chosen tier per post, vision reject reasons, true pixel dimensions of each winner, and Searlo credits per post (expected unchanged at ~10.5).

## Out of scope
Templates, prompts, layout, bio formats, Searlo cascade order and the pending Mistral batch work are untouched. Existing published posts are not modified unless you ask for a backfill.

## Technical notes
All changes live in `searchFeaturedImage`, `probeImage` and `validateImageWithVision` in `supabase/functions/generate-post/index.ts`, plus one nullable diagnostic column on `posts`. Publishing (`publish-post`) keeps hot-linking the winner through `images.weserv.nl` exactly as it does now.
