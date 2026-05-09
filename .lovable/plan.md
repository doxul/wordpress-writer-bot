Root cause: the two URLs still contain the old saved WordPress HTML, not the updated renderer output. Their live source still has the old `border-left` cards, gray `currentColor` vote icons, weak shadow, and no `Reveal Punchline` button. So changing `generate-post` only affects newly generated content; it does not rewrite already-published WordPress posts.

Plan:

1. Update the republish flow to overwrite existing WordPress posts instead of creating another duplicate post.
   - In `supabase/functions/republish-posts/index.ts`, if a saved post already has `wordpress_post_id`, publish with `POST /wp-json/wp/v2/posts/{id}`.
   - Only fall back to creating a new WordPress post when no existing WordPress ID is stored.

2. Add a joke HTML normalizer inside the republish function for old joke posts.
   - Detect existing joke-card HTML (`jf-jokes-container` / `jf-card`).
   - Convert old one-line joke cards into the current dadjokes-style card HTML before sending to WordPress.
   - Preserve the visible joke text and scores as much as possible.
   - Add the stronger shadow, compact vote column, colored thumbs, and `Reveal Punchline` button/panel for every card.

3. Keep the existing generator template unchanged except where needed to share the exact same final HTML style.
   - No prompt changes.
   - No changes to other templates.
   - No database schema changes.

4. After implementation, verify by checking generated/republished HTML markers:
   - no old `border-left:6px` card styles
   - colored SVG `fill="#2D7FF9"` / `fill="#F47C7C"`
   - `Reveal Punchline` exists on every joke card
   - stronger card `box-shadow` is present

Important note: once this is implemented, those two already-published URLs still need to be republished through the app so WordPress receives the updated HTML.