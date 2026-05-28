# Fix 3 Net Worth Post Issues

## Why these happened

**1. Missing featured images (Mamoudou Athie, Pepi Sonuga)**
Both posts were published through `bulk-generate/index.ts`, not `publish-post/index.ts`. The bulk path still uses the OLD image logic: if `generateResult.featuredImageUrl` is empty, it publishes with no image — no AI retry, no inline `<img>` fallback. DB confirms both rows have `featured_image_url = NULL` and `error = NULL`. The new 3-attempt Lovable AI image generation + inline `<img class="hotlinked-featured">` lives only in `publish-post`.

**2. "Mamoudou Athie Biography" appearing in Spouse field**
The `ARTIFACT_RE` guard and self-name guard only run inside `extractSearloSnippets`. The bad value leaked in through a different extraction path (Wikidata / Mistral bio-fill) and was written directly to the "At a Glance" table without re-validation. Yes, we fixed it for the Searlo path — but not as a final backstop.

**3. Net worth $10M vs Google's $1–3M**
The figure picker has no sanity check against the spread of candidate values. When one outlier source quotes $10M and others quote $1.5M, $2M, $2.5M, the picker can latch onto the outlier.

## Plan

### Fix A — Bulk generate: image guarantee
In `supabase/functions/bulk-generate/index.ts`, mirror `publish-post`'s image block:
- If `featuredImageUrl` exists → upload to `post-images` bucket as today.
- If missing → call Lovable AI Gateway (`google/gemini-2.5-flash-image`) up to 3 attempts.
- If all attempts fail → publish anyway with `error` logged on the post row (status stays `published`).
- Build WP content with a single top-of-content `<img class="hotlinked-featured" src="...">` (idempotent: skip if already present).
- Remove `wpPostData.meta.fifu_image_url` from bulk-generate (FIFU is no longer used).

### Fix B — Final spouse/family sanitizer
In `supabase/functions/generate-post/index.ts`, add a last-mile sanitizer that runs right before the bio is used to render the At a Glance table. For each of `spouse`, `children`, `parents`:
- If value matches `ARTIFACT_RE` (Biography, Net Worth, Wikipedia, etc.) → `Unknown`
- If value contains the subject's own last name → `Unknown`
- If `looksLikePersonName(value)` returns false → `Unknown`

This is a backstop regardless of which upstream extractor (Searlo, Wikidata, Mistral) produced the value. Log when the sanitizer fires.

### Fix C — Net worth sanity check
In `generate-post/index.ts`, where Searlo candidate net-worth figures are ranked:
- Compute median of all numeric candidates.
- If chosen figure > 3× median AND ≥ 2 other candidates fall within 2× of median → prefer the median-bucket figure.
- Cap chosen figure at 5× the lowest credible (tier-1 source) candidate.
- Log the rejected outlier and the chosen value with reasoning.

## Out of scope
- All templates (Listicle, Recipe, Article, Info List, Joke, Fashion News) — locked.
- `publish-post/index.ts` image logic — already correct.
- Theme colors, "At a Glance" header styling.
- WP `featured_media` slot (we use inline `<img>` only).

## Verification
1. Re-run bulk generation for Mamoudou Athie and Pepi Sonuga → confirm `featured_image_url` populated and inline `<img>` appears at top of WP content.
2. Force image generation failure (bad prompt) → confirm post still publishes with `status='published'` and `error` logged.
3. Regenerate Mamoudou Athie → confirm Spouse = `Unknown` and sanitizer log fires.
4. Confirm net worth lands in the $1–3M band with rejection log for the $10M outlier.

## Files to change
- `supabase/functions/bulk-generate/index.ts` (Fix A)
- `supabase/functions/generate-post/index.ts` (Fix B + Fix C)