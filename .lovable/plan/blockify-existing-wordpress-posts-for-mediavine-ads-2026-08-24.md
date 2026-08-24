# Blockify existing WordPress posts for Mediavine ads

Existing published posts (e.g. `cream-of-mushroom-chicken-thigh-recipe`) store their whole body as one giant HTML string wrapped in a single `<div class="wprm-recipe-post">`. Mediavine's in-content ad injector needs many top-level sibling elements/blocks to place ads between, so it currently finds almost no valid slots.

The fix is a **new reusable "Blockify Posts" tool** in the app that walks every post on a chosen WordPress site over the REST API, rewrites the stored HTML into paragraph-level Gutenberg blocks, and saves it back. **No visual change**: every element keeps its exact tag, classes and inline styles — only the surrounding block comments and the giant wrapper div change.

## What the converter does per post

1. Fetch `content.raw` for the post via the WP REST API.
2. Skip posts already converted (content contains `<!-- wp:` at the start, or our `<!-- BLOCKIFIED-V1 -->` marker) so re-runs are safe.
3. Unwrap the outer full-width wrapper (`div.wprm-recipe-post`, or any single root `div` that contains the entire body). Its inline `font-size / line-height / text-align` styles are re-applied to the inner text blocks so typography is identical.
4. Walk the top-level nodes and emit one block per node:
   - `<p>` → `wp:paragraph` (each paragraph its own block → an ad slot for Mediavine)
   - `<h2>`–`<h4>` → `wp:heading` (keeps `id` anchors so the Table of Contents and Jump links still work)
   - `<ul>/<ol>` → `wp:list` + `wp:list-item` when the markup is plain; kept inside a single `wp:html` when it carries custom inline styles (so the custom dots/step circles survive)
   - `<img>` → `wp:image`
   - Loose text nodes → `wp:paragraph`
   - Everything visual/complex (recipe-buttons strip, `<style>`, auto-TOC, recipe card header, ingredients/directions/nutrition/notes card body, YouTube embed div, FAQ accordion, tables) → one `wp:html` block **per section**, split at each section boundary instead of one block for the whole card. That yields ~8–15 top-level blocks for the card area alone while byte-for-byte preserving its markup.
5. Prepend the `<!-- BLOCKIFIED-V1 -->` marker and `PUT` the result back to `/wp-json/wp/v2/posts/{id}` with `content` only — title, slug, dates, author, featured image, categories and tags are never touched.
6. Also update our own `posts.content` row when a matching `wordpress_post_id` exists, so future republishes don't undo the change.

Expected outcome for the example post: from **1 top-level block** to roughly **60–90 blocks** (intro paragraphs, each heading, each card section, video, conclusion, FAQ), all individually editable in the WP block editor, with identical rendered output.

## Reusable feature (works for any site)

- New table `blockify_jobs`: site_id, status, current_page, total_count, processed/converted/skipped/failed counts, failed_posts, error.
- New edge function `blockify-posts`, modelled on the existing `cleanup-wp-media` job: paginates WP posts 20 at a time, self-continues before the 50s limit, writes progress to the job row.
- Supports a **dry-run mode** that reports, per post, how many blocks would be produced and whether any content bytes changed — run this first on tasty-chicken-recipes.com before writing anything.
- New `BlockifyPostsButton` in WordPress Settings next to the existing cleanup button, per site: "Preview (dry run)" and "Run", with live progress and a summary.

## Safety

- Idempotent: already-blockified posts are skipped.
- Byte-equality guard: after conversion, both versions are normalized (block comments and whitespace stripped) and compared. If the visible HTML is not identical, the post is **skipped and logged as failed**, never written.
- Batching + retry on WP 5xx, same as the existing WP jobs.

## Technical notes

- Files: `supabase/functions/blockify-posts/index.ts` (new), `src/components/settings/BlockifyPostsButton.tsx` (new), `src/components/settings/WordPressSettings.tsx` (mount the button), one migration for `blockify_jobs`.
- Parsing uses a hand-rolled top-level tag scanner (same approach already used in `generate-post`/`republish-posts`), not a DOM library — it keeps unknown markup verbatim.
- WP REST reads use `context=edit&_fields=id,link,content` with the site's application password, so we get raw (unfiltered) content.
- The recipe generator itself is left untouched.

## Out of scope

- Any layout, styling, copy, or image change.
- Mediavine script/ad-unit setup inside WordPress (theme-side, done in WP).
- Changes to how new posts are generated.
