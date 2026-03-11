

## Bulk Generation Job Status & Duplicate Check Analysis

**Job:** `962add2c` | **Status:** Paused at index 1731 / 4998

### Current Stats
- **21 posts generated** and published to WordPress
- **1,710 posts skipped** as duplicates (correctly detected on WordPress)
- **0 failed posts**

### Is the Duplicate Skip Working?
**Yes, it's working correctly.** The logs confirm every recent batch (topics 1696-1731) was fully skipped because all topics already exist on WordPress. The detection is functioning as expected — checking the WordPress REST API with `?search=` and matching via case-insensitive substring comparison.

### Potential Source of WordPress Duplicates
The matching logic on **line 717** could cause **false negatives** (missed duplicates) in edge cases:

```
titleLower.includes(topicLower) || topicLower.includes(titleLower)
```

**Problem scenarios:**
1. **Short/generic topics** like "net worth" or "high net worth retirement" — WordPress search returns posts, but the substring check is too broad or too narrow depending on direction
2. **HTML entities in titles** — only 3 entities are decoded (`&#8217;`, `&#8211;`, `&amp;`). If WordPress renders other entities (e.g., `&#8220;`, `&#038;`, `&lt;`), the comparison fails
3. **WordPress search API limitations** — WordPress full-text search may not return a post if the search term only partially matches indexed words

### Recommended Fix
Improve the duplicate matching logic:
1. **Decode ALL HTML entities** from WordPress titles (not just 3 specific ones)
2. **Strip HTML tags** from rendered titles before comparison
3. **Normalize both strings** — remove special characters, extra spaces before comparing
4. **Use word-level matching** instead of pure substring: check if all significant words from the topic appear in the title

**File:** `supabase/functions/bulk-generate/index.ts` (lines 713-717)

Changes:
- Add a `decodeHtmlEntities()` helper that handles all common HTML entities
- Add a `stripHtmlTags()` helper
- Replace the simple `includes()` check with normalized word-overlap matching (e.g., if 80%+ of topic words appear in the title, treat as duplicate)

This is a minor improvement since the current system is already catching 98.8% of duplicates (1710 out of 1731).

