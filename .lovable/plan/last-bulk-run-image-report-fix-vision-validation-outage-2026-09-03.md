# Last Bulk Run: Image Report + Fix Vision Validation Outage

## What the run did (job 688c900b, 3 Sep 17:58–18:03 UTC)

11/11 topics completed, 0 failed. **Every post got a featured image** (previous run: 7/11), all landscape and all above 1000px wide:

| Post | Dimensions | Tier |
|---|---|---|
| Laurent & Larry Bourgeois | 1203x570 | probe-verified-vision-outage |
| Walter Wang | 1600x900 | probe-verified-vision-outage |
| Pepi Sonuga | 1677x1118 | probe-verified-vision-outage |
| Mamoudou Athie | 1222x816 | probe-verified-vision-outage |
| DC Curry | 1200x675 | probe-verified-vision-outage |
| Annie Monroe | 1109x740 | probe-verified-vision-outage |
| Shah Rukh Khan | 1920x1080 | probe-verified-vision-outage |
| Rihanna | 1000x666 | probe-verified-vision-outage |
| Shakira | 1164x600 | probe-verified-vision-outage |
| Jackie Chan | 1920x1080 | probe-verified-vision-outage |
| Tom Cruise | 1200x678 | probe-verified-vision-outage |

No Getty comp/watermark URLs won this time, and Searlo stayed at 7–14 credits per post (unchanged).

## The problem (verified in logs)

**The vision check never ran once.** Every single call — 65 attempts across the 11 posts — failed identically:

```text
Vision validate http 400: {"error":{"message":"Cannot fetch content from the
provided URL. The URL is blocked by robots.txt rules..."}}
```

The vision request passes the image as an `images.weserv.nl` proxy URL, and the AI gateway refuses to fetch it because weserv's robots.txt disallows crawlers. So:

- Images only landed because the new "vision unavailable" safety net accepted the top hard-probed candidate.
- Quality checks that only vision can do — watermark/text overlay, back-of-head, wrong person, movie still, AI-generated — were skipped for all 11 posts. Two chosen images look questionable on that basis (the DC Curry pick is a Stephen Curry photo; the Rihanna pick is a Blue Ivy Met Gala photo), which is exactly the failure vision exists to catch.

The fallback is doing its job (no more empty posts), but the actual validator is dead.

## Plan

### 1. Stop passing a proxy URL to the vision model
Download the candidate's bytes inside the edge function (through the weserv proxy, which works fine server-side) and send them to the model as an inline base64 data URL. No external fetch by the gateway means no robots.txt block. Keep the 15s timeout and cap the inlined image (max ~1024px wide, JPEG q80) so payloads stay small.

### 2. Keep the outage path, but make it visible
The "accept top hard-probed candidate" fallback stays as the safety net. Record in the post's image diagnostics whether the winner was vision-approved or accepted during an outage, so a run like this one is obvious immediately instead of needing a log dig.

### 3. Log the gateway error body on failure
Include the truncated error message in the persisted diagnostics, not just the status code, so the next infrastructure failure names itself.

### 4. Verify
Re-run the same 11 topics and report per post: chosen tier (expect `vision-approved`, not `vision-outage`), vision verdicts and reject reasons, true dimensions, and Searlo credits (expect unchanged, ~10–14/post). Confirm the wrong-subject picks (DC Curry, Rihanna) get rejected once vision actually runs.

## Out of scope
Templates, prompts, layout, bio formats, Searlo cascade, and the pending Mistral batch work stay untouched. Existing published posts are not modified unless you ask for a backfill.

## Technical notes
Changes are confined to `validateImageWithVision` / `visionAttempt` and the diagnostics object in `supabase/functions/generate-post/index.ts`. The image is fetched via `images.weserv.nl` server-side, converted to `data:image/jpeg;base64,...`, and passed in the existing `image_url` content part. Bulk persistence of `posts.image_diag` already exists and needs only the two extra fields.
