# Cheaper photo checking — same quality

The photo check is the only place AI credits are spent on images: each candidate photo is sent to a Google model that answers "is this the right person, sharp, horizontal, no watermark". Last week that was about 2,500 checks for roughly 8 credits.

Straight answer on the two ideas you raised:
- **Free:** not fully. Identity ("is this really this person") can only be judged by a vision model. Everything *around* it can be free, and that removes most of the calls.
- **Mistral:** not possible here. The models available to this app through Lovable are text-and-image capable only in the Google and OpenAI families; no Mistral vision model is offered, so switching there isn't an option.

What is possible, without touching quality:

## 1. Send smaller pictures (biggest saving, zero quality risk)
Right now the full-size original photo is uploaded to the checker. The checks being made — orientation, sharpness, watermark, who it is — are all decidable from a modest image. Downscale each candidate to ~640px wide before sending. This is where nearly all the cost sits, so this alone should cut the bill by roughly half to two-thirds.

Guard: blur/low-resolution judgement stays truthful because real resolution is already measured for free from the search result before the check runs; the model is only asked about visible quality.

## 2. Never pay twice for the same photo
Store each verdict (photo + subject → pass/fail + reason) in the backend. Reruns, force-regenerations, retried posts and repeated celebrities then cost nothing. On a busy week with re-runs this is a large share of the calls.

## 3. Stop checking photos that will be thrown away anyway
Today some candidates are checked and only afterwards found undeliverable (host blocks hot-linking) or off-subject. Reorder so the free tests — deliverability, dimensions, host, filename, subject-name match — all run first, and stop as soon as one photo passes. Fewer calls per post, same winner.

## 4. Use the cheaper model, with a safety net
Move the check to the low-cost Gemini model (`google/gemini-3.1-flash-lite`) and keep the current model as an automatic second opinion whenever the cheap one rejects on identity or returns an unclear answer. Rejections are where mistakes cost quality; passes are cheap to double-check by the existing name-matching code that already runs.

Verification before this is left in place: replay ~30 recently seen candidate photos (a mix of accepted and rejected) through old and new setups and compare verdicts. If the cheap model disagrees on any acceptance, step 4 is dropped and only steps 1–3 ship — they are quality-neutral by construction.

## Expected outcome
Roughly 8 credits/week today → about 1–2 credits/week, with identical photo selection behaviour.

## Technical notes
- `supabase/functions/generate-post/index.ts`: `fetchImageAsDataUrl` gains a downscale step through the existing `images.weserv.nl` proxy (`w=640&output=jpg&q=70`), falling back to the raw bytes if the proxy refuses the host.
- New table `public.image_vision_verdicts` (hash of normalized image URL + normalized subject, verdict, reason, model, created_at) with RLS + explicit GRANTs; `validateImageWithVision` reads/writes it before calling the gateway.
- Pass ordering in `searchFeaturedImage`: `passesDelivery` and the free scoring filters move ahead of `validateImageWithVision`; keep the existing tier/fallback structure and Pass D untouched.
- Model constant becomes `google/gemini-3.1-flash-lite` with escalation to `google/gemini-3-flash-preview` on `unavailable`, unparseable output, or an identity-based rejection.
- `image_diag` gains `vision_cached` and `vision_escalated` counters so a run can still be explained afterwards.
- Bump `BUILD_TAG`, deploy `generate-post`, then run the replay comparison plus one live single-post generation.
