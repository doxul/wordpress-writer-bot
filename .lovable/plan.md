You are right. Image strategy should be: search Google / Bing / DDG and link the result as an `<img>` tag. No AI image generation. There is already a `searchFeaturedImage` function that tries Google → Bing — we need to use it as the only source of truth and remove the AI-image fallback I added.

What actually happened for Mamoudou Athie's regenerated post:
- `searchFeaturedImage` returned `https://ntvb.tmsimg.com/...` (a TV listings image of someone else).
- The "on-subject" guard correctly rejected it because the URL didn't contain his name token.
- After rejection, `articleImageUrl` became empty.
- `bulk-generate` then did nothing useful for the image (the AI image fallback also produced nothing visible, and a previous run's FIFU-only image isn't being injected in the new path).
- Result: no featured image, no inline `<img>` at the top of WP content.

Plan:

1. Remove AI image generation everywhere in the publishing path
- In `bulk-generate/index.ts`, remove the Lovable AI Gateway image generation block (the `gemini-2.5-flash-image` calls and 3-attempt loop) and the LOVABLE_API_KEY image branch.
- In `publish-post/index.ts`, remove the matching AI generation block. Keep only: if a Cloud image URL exists, hot-link it; otherwise publish with no image.
- Update memory: featured images come from search-and-hotlink only, never AI generation.

2. Add a real fallback chain using search, not AI
- Extend `searchFeaturedImage` to also try DuckDuckGo image search as a third source after Google and Bing.
- Replace the strict "URL must contain subject name token" guard with a softer check: prefer name-in-URL matches, but if none of Google/Bing/DDG returns a name-matching URL, accept the top result from the highest-priority source instead of returning nothing. This avoids the "rejected → no image" failure we just saw.
- Add a few retry query variations (subject + "actor" / "celebrity" / "biography") so people without name-tagged images still get hits.

3. Hot-link the search result without re-hosting (no Cloud upload)
- Currently `bulk-generate` uploads images to the `post-images` Cloud bucket. Since the user wants pure hot-linking, change the publish path to embed the search-result URL directly in the WordPress content as `<img class="hotlinked-featured" src="<search url>" ... />`.
- Stop writing search-result URLs into the `post-images` bucket; that defeats hot-linking and consumes storage.
- Keep one inline `<img>` tag idempotently at the top of WP content. Do not use FIFU meta.
- If all search sources return nothing, publish the post without an image and log an `error` like `published without image: search returned no result`.

4. Apply the same change to single-post publish
- `publish-post/index.ts` should follow the same chain: if `post.featured_image_url` is a search URL, hot-link it as-is; if missing, run `searchFeaturedImage` (or accept whatever generate-post returned) and embed the URL directly.
- No Cloud upload, no AI image fallback.

5. Fix the two remaining content bugs on the same regenerated path
- Spouse field: the final family sanitizer is in place in `generate-post`, but logs show `spouse="Mamoudou Athie Biography"` still made it out. Move the artifact/self-name backstop so it runs after every bio-merge step including the very last assignment used to render the At a Glance table, and add a hard last-mile check on the rendered HTML to replace any `<td>...Biography</td>` (and similar artifact words) with `Unknown` for `spouse`, `children`, `parents`.
- Net worth: logs show "normalized to $900 Thousand" but the live page still says `$10 Million`. Run the net-worth normalization on the fully assembled final HTML (after the box, At a Glance row, intro, FAQs, yearly earnings) as the very last step, before returning. Also, for ranges like "$10 Million and $10 Million" rewrite to a sensible range derived from the chosen figure.

6. Verify on the real backend
- Deploy `generate-post`, `bulk-generate`, and `publish-post`.
- Re-trigger generation for Mamoudou Athie and Pepi Sonuga (and one or two others) and confirm in logs and on the live URL:
  - inline `<img class="hotlinked-featured" src="https://...">` from Google/Bing/DDG search appears at the top,
  - Spouse is `Unknown`,
  - Net worth shows the chosen figure (target $1–3M range based on actual sources), with no `$10 Million` text anywhere in the post.

Out of scope:
- Templates remain locked.
- No backend AI image generation will remain in the publish pipeline.

Files to change:
- `supabase/functions/generate-post/index.ts`
- `supabase/functions/bulk-generate/index.ts`
- `supabase/functions/publish-post/index.ts`
- `mem://index.md` (update the "Featured images" core rule to reflect search-and-hotlink, no AI generation)