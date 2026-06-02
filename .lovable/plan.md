## Plan

### 1. Fix Jackie Chan birthplace cleanup
- Update the final birthplace normalization in `generate-post` so it strips both date formats:
  - `April 7, 1954, ...`
  - `7 April 1954, ...`
- Normalize historical labels before city hierarchy:
  - `British Hong Kong` → `Hong Kong`
  - `Victoria Peak, British Hong Kong` → `Victoria Peak, Hong Kong`
- Add a deterministic subject override for known Jackie Chan cases if upstream gives only `British Hong Kong`, so the final row becomes:
  - `Victoria Peak, Hong Kong`

### 2. Fix net worth range duplication
- Add a `normalizeNetWorthFigure()` helper used immediately after `headingFigure` is selected.
- Collapse duplicate range segments like:
  - `$500k – $500k – $1 Million` → `$500k – $1 Million`
  - `$500k – $500k – $500k – $1 Million` → `$500k – $1 Million`
- Update the final net-worth sanitizer so it replaces larger ranges before single figures and recognizes `k/m/b` suffixes, preventing the current partial replacement bug.
- Apply the same normalized value to:
  - top Estimated Net Worth box
  - At-a-Glance Net Worth row
  - paragraphs/FAQ lines mentioning net worth

### 3. Preserve image relevance while enabling retries
- Change `searchFeaturedImage()` from returning only one URL to collecting ranked candidates from Google → Bing → DuckDuckGo.
- Keep the current quality rules:
  - strip “net worth/biography/wiki” suffixes from queries
  - prefer on-subject URLs first
  - prefer recent/current-year image queries
  - avoid obviously old image URLs
- Return the best candidate as `featuredImageUrl`, plus the next 3–4 ranked alternatives as metadata for publishing.

### 4. Add WordPress post-publish image verification
- In `publish-post`, after creating the WordPress post, fetch the live WordPress URL and inspect the first `.hotlinked-featured` image.
- Treat the image as failed when:
  - the rendered image is still a lazy-load placeholder/data URI
  - the expected URL is missing from `src`/`data-src`
  - a direct image fetch with WordPress-like referer/user-agent returns blocked/forbidden/invalid content
- If failed, update the WordPress post content with the next ranked image candidate and re-check.
- Try up to 4 total image candidates.
- If all fail, publish without an image and save a clear post error like `published without image: all hotlink candidates failed`.

### 5. Add diagnostics so failures are visible
- Log each image attempt with source/candidate URL, verification result, and reason.
- Store the final working image URL back on the post row when a later candidate succeeds.
- Keep using hot-linked search images only, matching the project rule: no AI image generation, no Cloud image upload, no FIFU.

### Why this should fix the current examples
- Jackie Chan: the date leak is `7 April 1954`, which the current regex does not strip; the new regex will.
- Pepi Sonuga: the current sanitizer replaces `$1 Million` inside `$500k – $1 Million`, causing duplicated `$500k`; the new range-aware sanitizer will prevent that.
- Pepi/Mamoudou/Annie/SRK images: WordPress is receiving image tags, but some remote hosts likely block hotlink rendering. The retry loop will only swap images after live WordPress verification fails, so relevance stays high while reliability improves.