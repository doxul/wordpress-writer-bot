

## Plan: Replace YouTube Data API with direct HTML scraping

### Problem
The YouTube Data API v3 quota (100 searches/day) gets exhausted during bulk generation, preventing YouTube video embeds.

### Solution
Replace the `searchYouTube()` function in `supabase/functions/generate-post/index.ts` (lines 340-385) with a scraping approach that fetches YouTube search results HTML and extracts the first video ID via regex.

### Changes

**File: `supabase/functions/generate-post/index.ts`**

Replace the `searchYouTube()` function (lines 340-385) with:

1. Fetch `https://www.youtube.com/results?search_query=<encoded query>` with a browser-like User-Agent header
2. Extract the first video ID using regex pattern `"videoId":"([a-zA-Z0-9_-]{11})"` from the HTML response
3. Return the same iframe embed HTML as before using the extracted video ID
4. Gracefully return empty string if scraping fails (same fallback behavior)
5. No API key needed — remove dependency on `YOUTUBE_API_KEY`

No other files change. The embed HTML format stays identical, so templates and the frontend need no updates.

