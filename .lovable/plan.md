

## Investigation: Featured Image Not Being Generated

### Root Cause

This is **not caused by the AI model change**. The AI model (Ministral 3 14B) is only used for text generation — featured images come from Google Image scraping, which is a separate process.

The logs confirm the issue clearly — for every topic in the batch, the function logs:
```
No Google Image found via scrape for: shah rukh khan net worth
No Google Image found via scrape for: Will smith net worth
No Google Image found via scrape for: kylie jenner net worth
```

The `searchGoogleImage()` function scrapes `google.com/search?tbm=isch` and uses regex patterns to extract image URLs from the HTML. **Google frequently changes their HTML structure**, which breaks these regex patterns. The two patterns used are:
1. `\["(https?:\/\/[^"]+\.(?:jpg|jpeg|png|webp))",\d+,\d+\]` — primary pattern
2. `"ou":"(https?:\/\/[^"]+\.(?:jpg|jpeg|png|webp)[^"]*)"` — fallback pattern

Both are now returning no matches, meaning Google has updated their page structure.

### Additional Issue

The search query passes the raw topic string (e.g., "shah rukh khan net worth") instead of extracting just the person's name ("shah rukh khan"), which would yield better image results. The memory mentions this optimization exists, but the code at line 696 passes `topic` directly without stripping suffixes.

### Proposed Fix

1. **Update the Google Image scraping regex** to match Google's current HTML structure by fetching a sample Google Images page and analyzing the new format
2. **Optimize the search query** by stripping common suffixes like "net worth", "biography", "salary", "wiki" from the topic before searching — this was documented as existing but isn't in the current code path for articles
3. **Add a fallback** using an alternative image source (e.g., Bing Images scrape or a direct image search API) so featured images aren't lost when one source breaks

### Technical Details

**File**: `supabase/functions/generate-post/index.ts`

- Lines 393-437: `searchGoogleImage()` function needs updated regex patterns
- Line 696: Search query needs suffix stripping before passing to image search
- The fix requires fetching a live Google Images page to reverse-engineer current HTML patterns, then updating the regex accordingly

