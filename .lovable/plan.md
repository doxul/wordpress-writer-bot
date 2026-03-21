

## Fix Incorrect YouTube Video for Obscure Topics

### Root Cause

The `searchYouTube()` function grabs the **first `videoId`** from YouTube's search results page HTML. The first video ID in the page JSON is often NOT a search result — it can be an ad, a "shelf" recommendation, or a completely unrelated promoted video. For well-known people (Tom Cruise, Shah Rukh Khan), the first real result is usually relevant. For obscure names like James Zenni, YouTube has no matching video, so whatever random video appears first gets embedded.

### Fix

**1. Extract video IDs more carefully from YouTube's search results JSON**
- Instead of matching the very first `"videoId":"..."` in the raw HTML, parse the `ytInitialData` JSON object that YouTube embeds in the page
- Look specifically inside `contents.twoColumnSearchResultsRenderer.primaryContents.sectionListRenderer.contents[0].itemSectionRenderer.contents` for actual search result entries (type `videoRenderer`)
- This skips ads, shelf recommendations, and promoted content

**2. Validate relevance by checking the video title**
- Extract the video title alongside the videoId
- Check if the title contains at least one keyword from the search query (e.g., "zenni", "net worth")
- If no video title matches, return empty string (no embed) rather than embedding a random video

**3. Add logging for debugging**
- Log the matched video title so we can see what was selected
- Log when a video is skipped due to irrelevance

### Expected Result
- For James Zenni: no YouTube embed (better than a wrong one)
- For Tom Cruise/Jackie Chan/SRK: same correct results as before
- No more random/unrelated videos appearing in posts

### Files Modified
- `supabase/functions/generate-post/index.ts`

