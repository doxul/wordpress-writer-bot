What actually went wrong in the last try:

1. The bulk job is still crashing after WordPress creates the post because `bulk-generate/index.ts` still references `cloudImageUrl` in the final database update, even though the image variable was renamed/removed. That is why you saw `cloudImageUrl is not defined`.
2. Pepi’s image is duplicated because the article generator already inserts an image at the top, then the bulk/publish path prepends another `<img class="hotlinked-featured">`. The fix needs to centralize image injection in one place only.
3. Mamoudou’s live URL is still showing the old `$10 Million` content because the previous changes affected generation going forward but did not repair/update that existing WordPress post URL. Also, when duplicate checking is bypassed, WordPress can create a new suffixed post instead of replacing the original slug.
4. The net-worth sanitizer currently formats deterministic fallback values like `$500 Thousand`, and it does not enforce the requested unknown-person range text everywhere. It also only normalizes dollar figures in lines that mention “net worth,” so stale figures can survive elsewhere.

Plan:

1. Fix the bulk crash
- In `supabase/functions/bulk-generate/index.ts`, replace the remaining `cloudImageUrl` reference with the actual hotlink variable (`featuredUrl`).
- Ensure the post status/database update never throws after WordPress returns 201.

2. Stop duplicate featured images
- In `generate-post/index.ts`, stop embedding the article featured image directly into the generated article body for net-worth articles.
- Keep returning `featuredImageUrl` separately.
- In `bulk-generate/index.ts` and `publish-post/index.ts`, make the publisher the only place that prepends `<img class="hotlinked-featured">`.
- Before prepending, remove any existing top featured image (`hotlinked-featured` or the old plain top image style) so republishing is idempotent and cannot produce two images.

3. Keep the search/hotlink image strategy only
- Keep Google → Bing → DuckDuckGo search.
- No Lovable AI image generation.
- No upload to `post-images`.
- No FIFU.
- If no search image is found, publish without image and record that error.

4. Fix unknown-person net-worth handling
- Add a final net-worth formatter that converts raw numbers like `$1000000` into readable money text.
- For unknown/weakly sourced people where Google/Searlo scrape or AI extraction cannot find a trusted figure, use the exact fallback range: `$500k – $1 Million`.
- Apply that final figure/range to the whole finished article content, not just lines containing “net worth,” so `$10 Million` or `$1000000` cannot leak through.

5. Repair the two live WordPress posts after the code path is fixed
- Update the existing Mamoudou Athie WordPress post at the current URL so it has one hotlinked image and no `$10 Million` text.
- Update the existing Pepi Sonuga WordPress post so it has only one featured image and uses the unknown-person range `$500k – $1 Million`.
- Confirm the original URLs, not newly suffixed duplicate posts, show the corrected content.

6. Deploy and verify
- Deploy `generate-post`, `bulk-generate`, and `publish-post`.
- Check function logs for no `cloudImageUrl` error.
- Verify both live URLs render exactly one top image where available and corrected net-worth text.