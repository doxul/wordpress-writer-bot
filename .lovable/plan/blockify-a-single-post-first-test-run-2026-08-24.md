# Blockify a single post first (test run)

Nothing has been converted yet — the completed job was a dry-run preview. Before touching all 7,912 posts, add a way to blockify exactly one post so you can inspect it in WordPress and on the live page.

## What gets added

A single-post mode for the existing Blockify tool:

- In WordPress Settings, next to the existing Blockify buttons, a small text input: "Post URL or slug" plus a **Blockify this post** button.
- Entering `https://www.tasty-chicken-recipes.com/cream-of-mushroom-chicken-thigh-recipe/` (or just the slug) and clicking the button converts that one post and reports the result inline: blocks before → blocks after, or the reason it was skipped/failed.
- Same safety rules as the bulk run: already-blockified posts are skipped, and if the visible HTML would change at all the post is not saved.

## How it works

`supabase/functions/blockify-posts/index.ts` gains an optional single-post path: when the request carries `site_id` plus `post_url` or `slug`, it
1. resolves the slug via `GET /wp-json/wp/v2/posts?slug=...&context=edit&_fields=id,link,title,content` (all statuses),
2. runs the same `blockifyContent` + `assertLossless` from `blockify.ts` — no changes to the converter itself,
3. writes the post back with `POST /wp-json/wp/v2/posts/{id}` (content only) and updates the matching `posts.content` row,
4. returns `{ post_id, slug, blocks_before, blocks_after, written, skipped_reason? }` synchronously — no `blockify_jobs` row, no background chain, so you get the answer immediately.

Frontend: `src/components/settings/BlockifyPostsButton.tsx` gets the input, the button, and the inline result line. The existing dry-run and full-run buttons stay exactly as they are.

## After you approve

I deploy the function, then you paste that recipe URL and click **Blockify this post**. Once you've checked the post in the WP editor and on the front end, you run the full **Blockify posts** button yourself.

## Out of scope

- Any change to the block conversion logic, layout, styling or images.
- Starting the full 7,912-post run — that stays your call.
