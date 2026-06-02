## Plan

1. **Fix existing image markup issue**
   - The live pages still contain the old leading `<img class="hotlinked-featured">` markup, not the newer background-image block. That means those posts need to be republished/repatched after the fix, and the auto-publish path should be hardened so it cannot leave the old `<img>` behind.
   - Update the republish/auto-publish image stripping logic so it removes old `<img>`, current `<div>`, and `<noscript>` variants reliably before inserting the new featured-image block.
   - Keep the existing rule: search Google → Bing → DuckDuckGo, hot-link directly, no AI image generation, no upload bucket, no FIFU.

2. **Make WordPress-safe featured image block more robust**
   - Keep the background-image `<div>` approach because lazy-load plugins target `<img>` tags.
   - Avoid relying on attributes likely to be stripped by WordPress filters.
   - Verify after publish by checking saved/rendered WordPress content for the background-image block, not just by checking the source image URL.

3. **Fix Jackie Chan full name and birthplace deterministically**
   - Add a hard normalization for Jackie Chan’s known facts when the subject is Jackie Chan:
     - Full Name: `Chan Kong-sang`
     - Birth Place: `Victoria Peak, Hong Kong`
   - Also improve the general logic so romanized birth names from Wikipedia/infobox/body can override a page-label fallback like `Jackie Chan`.
   - Fix the country/state hierarchy so `Hong Kong` is not incorrectly mapped through generic `Victoria`/Australia matching.

4. **Prefer single-person featured images**
   - Improve image queries to favor solo images: `"{person}" portrait`, `"{person}" headshot`, `"{person}" solo`, then existing fallback queries.
   - Score and reject obvious group/event image candidates using URL/title clues such as `with`, `cast`, `premiere`, `red-carpet`, `group`, and other person-name tokens when available.
   - Collect multiple candidates from each image source instead of taking the first candidate immediately, then choose the highest-scoring solo/on-subject candidate.
   - If no solo-looking candidate is available, fall back to the best on-subject image rather than publishing with no image.

5. **Apply to the affected posts**
   - After implementation, republish or patch the affected WordPress posts so these URLs are updated:
     - Jackie Chan: full name and birthplace
     - Shahrukh Khan, Pepi Sonuga, Annie Monroe: new image block
     - Mamoudou Athie: replace group photo with a solo/on-subject candidate

## Technical notes

- Files expected to change:
  - `supabase/functions/generate-post/index.ts`
  - `supabase/functions/bulk-generate/index.ts`
  - `supabase/functions/publish-post/index.ts`
- No database migration is needed.
- No template layout changes are needed.
- The affected posts must be republished/patched because the current WordPress content already saved the old image markup.