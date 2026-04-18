

Looking at the logs:

**Tom Cruise**: Firecrawl returned **0 links** for `"tom cruise"` query. Then fell back to raw Google scraper which got HTTP 429 (rate limited). Result: no profiles.

**Jackie Chan**: Firecrawl returned 128 links and picked 3 (Instagram, Facebook, Twitter). Missing YouTube — Google shows a YouTube profile too. Likely the YouTube link in Google's knowledge panel uses `/channel/UC...` or `/@handle` and either wasn't in the 128 links Firecrawl returned, or our regex filter rejected it.

Why Firecrawl returned 0 for Tom Cruise but 128 for Jackie Chan with the same code path: Google sometimes serves a consent/captcha interstitial. Firecrawl renders whatever Google returns — if Google returned a consent wall, there are no result links. Adding location + a small wait should make this consistent.

## Plan

Single file: `supabase/functions/generate-post/index.ts` — update `searchGoogleSocialsViaFirecrawl(name)`:

### 1. Make Firecrawl scrape more reliable
- Pass `location: { country: 'US', languages: ['en'] }` to bypass EU consent wall
- Add `waitFor: 2000` so knowledge panel renders
- If `links.length < 10`, retry once with query `"{name} instagram facebook youtube twitter"` — forces Google to surface the social row even if knowledge panel doesn't render

### 2. Improve YouTube link detection
- Current regex likely too strict. Accept all of:
  - `youtube.com/@handle`
  - `youtube.com/channel/UC...`
  - `youtube.com/c/name`
  - `youtube.com/user/name`
- Reject only: `/watch`, `/results`, `/shorts`, `/playlist`, `/feed`, `/about`, `/channels`, `/gaming`, `/music`, `/movies`, `/tv`
- Strip query params (Google often appends `?si=...`)

### 3. Better logging
- Log the first 5 youtube.com links Firecrawl returned (even rejected ones) so we can see why YouTube was skipped for Jackie Chan
- Log first 10 chars of markdown if links count is low (to detect consent wall)

### 4. Validation
- Re-run bulk for Jackie Chan → expect 4 profiles including YouTube
- Re-run bulk for Tom Cruise → expect profiles to appear

### Out of scope
- No UI changes, no DB changes, no other templates touched

