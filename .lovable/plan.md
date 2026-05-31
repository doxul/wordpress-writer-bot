Update the Recipe template in `supabase/functions/generate-post/index.ts` so the three header buttons (Print Recipe, Pin Recipe, Add to Collection) render at `font-size: 14px`.

Change:
- Add `font-size:14px` inline style to each `recipe-header-btn` anchor in the generated HTML.

No layout, color, copy, or other template changes. After deploy, existing posts must be regenerated/republished to pick up the new size, or you can add this WordPress Additional CSS to fix existing posts immediately:

```css
.recipe-header-btn { font-size: 14px !important; }
```