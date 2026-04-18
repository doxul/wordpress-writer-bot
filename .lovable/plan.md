

User wants: extract celebrity name from post title (strip " net worth"), search Google with just that name, and link directly to the social profile URLs that Google's knowledge panel shows — same as the screenshot/link they shared.

Approach: use Firecrawl (already documented as available connector) to scrape `https://www.google.com/search?q={name}` with `formats: ['links']`. Firecrawl renders the page so the knowledge panel's outbound social URLs come through cleanly — which is exactly what the raw fetch+regex approach has been failing to do.

## Plan

### 1. Connect Firecrawl
- Link the Firecrawl connector so `FIRECRAWL_API_KEY` is available to edge functions.

### 2. Update `supabase/functions/generate-post/index.ts`

**a. Clean name extraction**
- From the post topic/title, strip trailing modifiers: ` net worth`, ` biography`, ` bio`, ` age`, ` wiki` (case-insensitive).
- Trim → use as the Google query (e.g. `"Jackie Chan net worth"` → `"Jackie Chan"`).

**b. New helper `searchGoogleSocialsViaFirecrawl(name)`**
- POST to `https://api.firecrawl.dev/v2/scrape` with:
  - `url: https://www.google.com/search?q=${encodeURIComponent(name)}`
  - `formats: ['links']`
  - `onlyMainContent: false` (knowledge panel is in side rail)
  - `Authorization: Bearer ${FIRECRAWL_API_KEY}`
- From returned `links[]`, pick the FIRST URL per platform matching:
  - `instagram.com/{handle}` (not `/reels`, `/explore`, `/p/`, `/about`)
  - `facebook.com/{handle}` (not `/sharer`, `/login`, `/policies`)
  - `x.com/{handle}` or `twitter.com/{handle}` (not `/share`, `/intent`, `/home`)
  - `youtube.com/@{handle}`, `/channel/`, `/c/`, `/user/` (not `/watch`, `/results`)
  - `tiktok.com/@{handle}` (not `/discover`, `/foryou`)
- Strip Google redirect wrappers (`/url?q=...`) and trailing query/fragment if needed.
- Return `{ instagram, facebook, twitter, youtube, tiktok }`.

**c. Pipeline**
- Call this helper FIRST during the bio block.
- Use its results directly to fill `bioData.{platform}`.
- Existing Perplexity/regex logic stays as fallback only.
- Existing strict validation + render logic stays untouched.

**d. Logging**
- Log: cleaned name used, count of links Firecrawl returned, the picked URL per platform, final `visibleSocials` count.

### 3. Validate
- Re-generate Jackie Chan post → confirm Profiles section appears with same links Google shows.
- Spot-check Tom Cruise.

### Out of scope
- No UI/template/design changes.
- No DB changes.
- No changes to other templates.

### Files modified
- `supabase/functions/generate-post/index.ts`

### Requirements
- Connect Firecrawl connector (one-click) before deploy.

