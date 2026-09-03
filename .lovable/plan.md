# Fix Broken-Loading Images and the Wrong-Person Pick

## What I verified

Two different problems, both confirmed by testing the exact URLs from the last run.

### 1. Tom Cruise and Shah Rukh Khan images don't load (proxy can't fetch the source)

Both posts display the image through the `images.weserv.nl` proxy. The source loads fine when fetched directly, but the proxy is refused:

- Tom Cruise (`people.com/thmb/...`): direct fetch 200, proxy returns `{"code":404,"message":"The requested URL returned error: 403"}` — people.com blocks weserv.
- Shah Rukh Khan (`dawatmedia24.com/...`): direct fetch 200, proxy returns `{"code":404,"message":"The requested URL returned error: 302"}` — the host redirects and weserv refuses to follow it.
- DC Curry (`themysticsantafe.com/...`): proxy returns a real 170KB JPEG — so the proxy path itself works; it is host-specific.

So the `<img src>` in WordPress points at a proxy URL that returns JSON, not an image — hence a broken image. This got worse with yesterday's vision fix: the vision check now downloads the bytes itself (with a direct-fetch fallback), so a candidate can pass validation even though the host the article actually renders from cannot serve it. Nothing currently checks that the display URL works.

### 2. DC Curry got a completely irrelevant photo

The stored image is a black-and-white photo of **Willie Nelson** playing guitar. Two causes:

- The subject passed to image search and vision was resolved to **"Don Curry"**, not "DC Curry" — so the searches and the identity check were run against the wrong name.
- The vision prompt's identity rule has an escape hatch: it accepts an image that is *"plausibly the subject **or at least clearly a single celebrity-style portrait**"*. A clean Willie Nelson portrait satisfies that clause, so vision returned `ok` with no rejection recorded.

## Plan

### 1. Require the display URL to actually work before accepting a candidate
Add a final gate in the image selector: fetch the exact proxy URL that `publish-post` / `bulk-generate` will render (`images.weserv.nl/?url=...&w=1600&we&output=jpg&q=88`) and require a `200` with an `image/*` content type and a plausible byte size. If the proxy refuses the host, drop that candidate and continue down the ranked list instead of publishing a broken image. Use the same shared URL builder in all three places so the gate tests the real URL, never an approximation.

### 2. Add a proxy-friendly fallback instead of losing the image
When a good candidate passes everything except the proxy (like the two above), publish it as a direct hot-link without the proxy if the host serves cross-site requests; otherwise skip it. Order of preference: proxy-serveable → direct-serveable → next candidate.

### 3. Make the identity check strict
Remove the "or at least clearly a single celebrity-style portrait" clause and ask vision to name who it sees, then require that identification to match the subject. An unrelated celebrity must be rejected, not accepted as a generic portrait.

### 4. Use the correct public name as the image subject
Stop letting a bio-derived alias ("Don Curry") replace the topic's public name for image search and identity validation. Search and validate against the name in the topic, with the alias only as an extra allowed match — never as a replacement.

### 5. Record the reason in diagnostics
Log per-candidate proxy failures and identity mismatches in `image_diag` so any future bad pick is explainable from the post row.

### 6. Repair the affected live posts
Re-run image selection for the three posts named (Tom Cruise, Shah Rukh Khan, DC Curry) and update them in WordPress, without touching their text.

### 7. Verify
Re-run the same 11 topics and report, per post: chosen tier, true dimensions, the proxy HTTP status of the published URL, and the identity verdict — plus Searlo credits (expected unchanged, ~10.5/post).

## Out of scope
Templates, prompts, layout, bio formats, Searlo cascade order and Mistral batch work are untouched. No other published posts are modified.

## Technical notes
Changes are confined to `searchFeaturedImage`, `visionAttempt` and the image subject resolution in `supabase/functions/generate-post/index.ts`, plus a shared `toProxiedImageUrl` used by `publish-post` and `bulk-generate` so the gate and the published URL are always identical. The image pipeline still uses only free search engines plus Lovable AI vision — no Searlo credits.
