I checked the new live post. It is using the deployed V3 renderer (`RECIPE-CARD-V3` is present, no `wp-block-list`, no old spacing), so this is not the old deployment problem anymore.

The remaining issue is that V3 still outputs real `<ul>`, `<ol>`, and `<li>` elements. Even inside raw HTML, the WordPress theme/front-end list styling can still interfere with marker positioning. The custom dot/number spans are inside flex list items, so the dots and numbered circles can render off-baseline or combine oddly with list semantics.

Plan:

1. Update only the approved recipe-card body renderer
   - Keep the locked Recipe template structure unchanged.
   - Change `renderRawList` so recipe-card Ingredients, Directions, and Equipment use neutral raw HTML containers instead of real list tags:
     - `<div role="list">`
     - `<div role="listitem">`
   - This fully bypasses WordPress/theme list marker behavior instead of trying to override it with `list-style:none`.

2. Fix marker alignment at the source
   - Make every row a stable flex row with `gap`, `align-items:flex-start`, and a dedicated text wrapper.
   - Set marker spans to `flex:0 0 auto` and add a small `margin-top` so dots, arrows, and number circles align with the first text line consistently.
   - Remove `value="1"`/ordered-list semantics from visual rows so numbers cannot be duplicated or reinterpreted.

3. Version and deploy
   - Bump the build tag and recipe marker to something like `RECIPE-CARD-V4`.
   - Deploy `generate-post` and `bulk-generate` so new bulk posts use the fix.

4. Validate with the same signals
   - Generate a test recipe and confirm:
     - `RECIPE-CARD-V4` present
     - no `<ul>`, `<ol>`, or `<li>` inside the recipe-card body list sections
     - no `wp-block-list`
     - no old spacing
   - Check a newly published/generated recipe visually for aligned dots and clean numbered steps.

Note: the existing Jello Poke Cake WordPress post will not repair itself automatically. After the generator is fixed, I can republish/repair that post too if you want.