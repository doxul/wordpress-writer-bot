## Correction

You’re right: these are newly generated posts after the earlier fixes. The database shows the bad examples were generated/published today, so the real issue is not “old posts.” The real issue is that the previous fixes were too weak: they mostly checked URL/title words and stored dimensions when available, but they did not reliably inspect the actual image or preserve some valid family facts through later validation.

## Why the fixes did not hold

### 1. Image rules are checking hints, not the actual picture
The current code rejects images when the URL/title/page metadata contains words like:
- `logo`
- `watermark`
- `from-behind`
- `closeup`
- `poster`
- `thumbnail`
- `ai-generated`

But if the image visually has text, a logo, a watermark, a back view, or a face-only crop and the URL does not say that, the image can still pass.

That explains cases like:
- DC Curry back-view image still passing.
- Annie Monroe face-only/tight crop still passing.
- Shakira image with logo/text still passing.
- Jackie Chan irrelevant image still passing if the URL/page metadata looked subject-related enough.

### 2. Google image results often lack dimensions/metadata in our scraper
The Bing and DuckDuckGo paths can return better metadata. The Google scraper often returns just the raw image URL. If width/height are not embedded in the URL, then vertical/portrait/low-resolution checks can be skipped or weakened.

So “prefer horizontal” was implemented, but not guaranteed for every candidate.

### 3. The selector over-scores “recent/event/full-body” queries
The current query set tries recent/full-body/event searches first. That can accidentally surface:
- news graphics,
- article thumbnails,
- music/event promo images,
- logos/text images,
- irrelevant entertainment images.

Then the scoring system can choose those over a simpler first Google/Bing result that looks better to a human.

### 4. Publish verification only checks whether the image loads
Bulk publishing verifies that the image URL renders through the proxy, but it does not check whether the image is:
- correct person,
- front-facing,
- horizontal,
- head-and-shoulders or wider,
- free of logo/text/watermark,
- not AI/synthetic.

So a bad image can pass because it technically loads.

### 5. Shakira spouse/partner can be found, then erased later
The earlier Wikidata P451 fix can produce:

`Gerard Piqué (Long-Term Relationship, Never Married)`

But a later validation step rejects spouse values that are not “proper person names only.” That means the useful parenthetical and accented name can make the value fail validation, get cleared, and then display as:

`Not publicly disclosed`

So the fix existed, but a later scrub/refinement step can undo it.

### 6. DC Curry parents can be missed due name variants and strict extraction
DC Curry is also known as Don “D.C.” Curry / Don Curry. The current bio extraction is strict about subject proximity and regex formats. If the public source uses a name variant or phrases parents differently, the parents field can remain unknown even if a normal Google search shows the answer.

## Comprehensive fix plan

### 1. Make image selection strict and visual, not just URL-based
Update `searchFeaturedImage` so every candidate goes through a real validation pipeline before it can be selected.

For each Google/Bing/DuckDuckGo candidate:
- Fetch the actual proxied image.
- Confirm it is a real image response.
- Read actual width/height when possible.
- Reject if too small.
- Reject if portrait/vertical.
- Reject if extreme banner/wide crop.
- Reject if known stock/watermark/logo/thumbnail source.
- Reject if the URL/page/title contains spammy bio/net-worth/wiki/poster/logo terms.

Important change: if no clean horizontal image is found, publish without a top image instead of using a bad fallback.

### 2. Prefer the first clean Google/Bing result
Change the selection strategy from “score everything heavily” to:

1. Search Google for the clean person name.
2. Take the first result that passes strict validation.
3. If none pass, search Bing.
4. If none pass, try safer modifiers:
   - `person name photo`
   - `person name event photo`
   - `person name interview photo`
   - `person name red carpet photo`
5. Only then try DuckDuckGo.

This matches what you see manually: the first relevant Google/Bing result is usually better than over-engineered recent/full-body scoring.

### 3. Add AI vision validation for borderline images
For image problems that cannot be detected from URL/dimensions, add a vision check using the existing Lovable AI capability.

Ask the model to classify the candidate as:
- likely correct person / not likely correct person,
- front-facing or not,
- has head-and-shoulders/body or face-only,
- contains text/logo/watermark,
- AI-generated/synthetic-looking,
- acceptable horizontal top image or not.

Reject the image unless it passes all required checks.

This directly targets the repeated failures:
- back-view DC Curry,
- face-only Annie Monroe,
- Shakira logo/text image,
- irrelevant Jackie Chan image,
- AI-generated-looking images.

### 4. Keep hard image requirements simple
Final image rules:
- Must be horizontal/landscape.
- Must show the actual subject or strongly match the subject metadata.
- Must show face plus shoulders/body, not only a tight face crop.
- Must not be from behind.
- Must not contain logos, large text, watermarks, collages, posters, memes, thumbnails, or AI-generated art.
- Must be decent resolution.
- If no candidate passes, no featured image is better than a bad image.

### 5. Preserve long-term partner spouse values
Update spouse validation so these are accepted:
- `Gerard Piqué (Long-Term Relationship, Never Married)`
- `A$AP Rocky (Long-Term Relationship, Never Married)`
- accented names like `Piqué`
- stage names with `$`, periods, apostrophes, hyphens, and initials

Also update the later scrub/refinement pass so it cannot erase a valid partner label.

### 6. Improve parent extraction for public figures
Add targeted parent recovery only when parents are missing:
- Search `"Name" parents father mother`
- Search `"Full Name" parents father mother`
- Search `"Name" family biography parents`
- Include name aliases like `Don Curry`, `D.C. Curry`, and `DC Curry` when known from full name/content.

Broaden accepted evidence patterns:
- `father is ...`
- `mother is ...`
- `born to ... and ...`
- `son of ... and ...`
- `daughter of ... and ...`
- `parents are ...`
- `parents named ...`

Keep the strict rule that parents must be explicit person names, not guesses.

### 7. Add image/fact diagnostics to logs
For each generated post, log:
- image queries used,
- first 10 candidates from Google/Bing,
- rejection reason per candidate,
- chosen candidate and why,
- whether vision validation passed/failed,
- spouse/parents source and whether any later scrub changed them.

This prevents “it should be fixed” guesses. We’ll be able to see exactly where a bad candidate slipped through.

### 8. Repair the known bad newly generated posts
After the logic is fixed, add/use a repair path that can re-run the new image/fact logic for already-published rows and update WordPress.

Known examples to repair:
- Shakira: spouse/partner and top image.
- DC Curry: parents and top image.
- Annie Monroe: top image framing.
- Jackie Chan: top image relevance.
- Laurent and Larry Bourgeois: watermark if still present.

### 9. Add regression checks for these exact failures
Add focused tests or fixtures so these do not regress again:
- Shakira partner must not become `Not publicly disclosed`.
- Partner labels with `Never Married` must survive all validation passes.
- DC Curry parent extraction must handle `DC`, `D.C.`, and `Don` variants.
- Image selector must reject vertical images.
- Image selector must reject URL/title/page hints for logo/watermark/text/poster/thumbnail.
- Vision validator must reject back-view, face-only, text/logo/watermark, and irrelevant-person candidates.

## Files to change after approval

- `supabase/functions/generate-post/index.ts`
  - image selection, candidate validation, image diagnostics
  - spouse/partner validation
  - parent extraction and name alias handling

- `supabase/functions/bulk-generate/index.ts`
  - use stricter image acceptance during auto-publish
  - do not treat “image loads” as “image is good”

- `supabase/functions/publish-post/index.ts`
  - keep top-image replacement consistent when repairing or republishing

- New repair function if needed:
  - `supabase/functions/repair-featured-images/index.ts`
  - reselect image and update already-published WordPress content

## Expected outcome

Future generated posts should stop using bad top images even when the badness is only visible in the pixels, and spouse/parents fields should keep publicly available facts when evidence exists.