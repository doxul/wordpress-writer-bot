
Goal: make the Profiles section actually appear in the generated Jackie Chan net worth post, without changing the existing card design.

What I found
- The published WordPress post for `jackie-chan-net-worth` does include the updated At a Glance rows, but it does not include the Profiles block at all.
- The generation logs show why:
  - `Google social: collected 0 candidate URLs`
  - extracted socials were mostly `Unknown`
  - Facebook came back as `www.facebook.com/jackie/` without `https://`
- Current render logic only shows Profiles when at least one social URL passes strict validation.
- Because the Google scrape returned nothing and the fallback Facebook value lacked protocol, all socials were treated as invalid, so the whole section was skipped.

Plan
1. Fix URL normalization before validation
- In `supabase/functions/generate-post/index.ts`, normalize protocol-less platform links from search evidence/Perplexity into full URLs:
  - `www.facebook.com/jackie/` -> `https://www.facebook.com/jackie/`
- Keep strict platform validation after normalization.

2. Strengthen the Google social scraper
- Update `searchGoogleSocialProfiles(...)` so it does not rely only on `/url?q=` extraction.
- Add parsing for the actual Google result HTML patterns currently returned in the edge runtime, so links like the ones visible in Google results can be captured more reliably.
- Keep the existing reserved-path filtering to avoid generic pages like `/reels`, `/discover`, `/watch`, etc.

3. Keep Google first, fallback second
- Continue using Google-linked results as the primary source.
- If Google still yields nothing, use normalized Perplexity/social evidence as fallback instead of dropping valid-looking platform URLs due only to missing protocol.

4. Add targeted debug logging
- Log:
  - raw social values before validation
  - normalized values
  - final validated values
  - count of `visibleSocials`
- This will make it obvious whether the section is skipped because extraction failed or because validation removed everything.

5. Validate end to end
- Re-generate Jackie Chan Net Worth.
- Confirm in logs that at least one social survives validation.
- Confirm the published WordPress post JSON contains the `Profiles` block.
- Confirm the public page shows the section under At a Glance and the links go to the correct accounts.

Technical details
- File to modify: `supabase/functions/generate-post/index.ts`
- No layout or design changes to the Profiles card
- No changes to other templates
- No database changes needed

Expected result
- Jackie Chan’s next generated article should show the Profiles section.
- If Google provides the links shown in search results, they will be used.
- If Google misses them but Perplexity returns a usable platform URL without protocol, it will still be normalized and rendered instead of being discarded.
