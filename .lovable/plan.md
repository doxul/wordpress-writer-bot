## Plan: permanently strip markdown from listicle product titles

### Problem
The live post still shows product titles like `**Hawaiian Tropic Broad Spectrum Sunscreen**`. The current fix cleans most AI title-generation paths, but the final render step still trusts `displayTitle` directly when building:
- product heading text
- image `alt` text
- generated WordPress anchor/TOC text derived from headings

### Fix
Update `supabase/functions/generate-post/index.ts` only.

1. Add/strengthen one shared title sanitizer for listicle product display titles.
   - Strip markdown characters: `*`, `#`, backticks
   - Strip leaked labels like `TITLE_TASK:` / `TASK 2:`
   - Strip leading numbering if present
   - Collapse whitespace

2. Use that sanitizer at every final assignment boundary:
   - batched parsed title
   - combined per-product title
   - spare refill title
   - last-ditch refill title
   - deterministic fallback title
   - final `productBlocks` render step before inserting into `<h3>` and `<img alt>`

3. Add HTML escaping at the final render point for product titles/descriptions where needed, so raw AI/product text cannot leak markup into the post HTML.

### Result
Future listicle posts will not render `**`, `#`, or backticks in product headings, image alt text, or the auto-generated table of contents, even if the AI returns markdown or a fallback path is used.

### Note
This will fix future generated posts. The already-published WordPress article at the URL you shared will still need to be republished or cleaned separately if you want that existing page corrected too.