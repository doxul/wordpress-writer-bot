I inspected the live watermelon rind post. It is still old generated HTML: the recipe card image and header buttons do not have `recipe-header-img` / `recipe-header-btn` classes, and several inline `font-size` values are still present, so WordPress typography settings and your hover CSS cannot control them.

Plan:
1. Update only the Recipe template output in `supabase/functions/generate-post/index.ts`.
2. Remove inline `font-size` from the recipe card header title, rating text, description, header buttons, time labels/values, and meta chips so WordPress theme typography can control sizing.
3. Add stable classes to the generated recipe card elements:
   - `recipe-header-img`
   - `recipe-header-title`
   - `recipe-header-rating`
   - `recipe-header-desc`
   - `recipe-header-btn`
4. Keep the existing layout, colors, backgrounds, borders, copy, and recipe structure unchanged.
5. Give you the matching WordPress Additional CSS for hover effects after the code change.

Important: this will fix newly generated/republished recipe posts. The existing watermelon rind post is cached and already contains old HTML, so it must be republished/regenerated after the function update for the classes and removed font sizes to appear on that URL.