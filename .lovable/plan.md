
Goal: make the Net Worth template pull social profile URLs directly from Google-linked results so the Profiles section appears reliably and points to the correct accounts, without changing the existing card design.

Why it is failing now:
- The current logic renders the Profiles card only when at least one valid social URL exists.
- Social URLs are currently sourced mainly from Perplexity text evidence, then heavily validated.
- Google often shows the correct social links in the search UI/knowledge panel, but those links do not reliably come through in Perplexity’s text output, so all five platforms stay `Unknown` and the section is skipped.

Plan

1. Keep the existing Profiles UI exactly as-is
- No visual/layout changes to the Net Worth template.
- No changes to the At a Glance table styling or placement.
- No changes to other templates.

2. Add a direct Google social-link lookup in `supabase/functions/generate-post/index.ts`
- Reuse the same approach already used in this file for Google image scraping: fetch Google search HTML server-side with a browser-like user agent.
- Add a small helper dedicated to social profiles, using a query like:
  - `${bioSearchName} official instagram facebook x twitter youtube tiktok`
- Parse the Google response for real outbound links to:
  - `instagram.com/...`
  - `facebook.com/...`
  - `x.com/...` or `twitter.com/...`
  - `youtube.com/...`
  - `tiktok.com/...`

3. Make Google the primary source for social URLs
- Use direct Google-extracted platform URLs first.
- Keep the current Perplexity/regex logic only as fallback if Google does not return a usable link.
- This is the simplest reliable approach based on what you asked for.

4. Tighten the extraction rules so links stay correct
- Only accept full platform profile/channel URLs.
- Reject generic platform pages like `/explore`, `/watch`, `/reels`, `/share`, `/home`, etc.
- Normalize accepted links into a clean canonical form before rendering.

5. Preserve current render behavior
- If at least one verified social URL is found, the existing Profiles section will render with the current icons.
- If none are found, the section will remain hidden.
- No extra placeholder text will be added.

Technical details
- File to modify: `supabase/functions/generate-post/index.ts`
- Likely changes:
  - add `searchGoogleSocialProfiles(...)` helper near the existing Google scraping helpers
  - call it during the Net Worth bio pipeline
  - merge Google results into `bioData.instagram/facebook/twitter/youtube/tiktok`
  - keep current validation/render code in place

Validation after implementation
- Re-generate the Jackie Chan article and confirm the Profiles section appears
- Spot-check at least one more celebrity (for example Tom Cruise)
- Verify each icon opens the correct profile and not a generic or unrelated page
