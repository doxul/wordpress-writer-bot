## Goal

Let the WP theme's typography settings control all recipe-header text sizes (no font-size declared anywhere in our HTML), and hand you a CSS snippet for hover effects to paste into Additional CSS.

## Change in `supabase/functions/generate-post/index.ts` (line 3270)

Remove the entire injected `<style>` block from the header. No font-size, no hover, no transition rules baked in. The header text elements already have no inline `font-size` — so titles, ratings, taglines, and buttons will fall back to the theme's typography settings.

Before:
```
`<style>.recipe-header-title{font-size:1.6rem;}.recipe-header-rating{font-size:0.85rem;}.recipe-header-desc{font-size:0.95rem;}.recipe-header-btn{font-size:0.8rem;}.recipe-header-img{transition:transform .25s ease;}.recipe-header-img:hover{transform:scale(1.05);}.recipe-header-btn{transition:transform .2s ease;}.recipe-header-btn:hover{transform:scale(1.05);}</style>` +
```

After: line removed entirely.

The semantic classes (`recipe-header-img`, `recipe-header-title`, `recipe-header-rating`, `recipe-header-desc`, `recipe-header-btn`) stay on the elements so you can still target them.

## Hover CSS to paste into Appearance → Customize → Additional CSS

```css
#wprm-recipe-card .recipe-header-img,
#wprm-recipe-card .recipe-header-btn {
  transition: transform .25s ease;
}
#wprm-recipe-card .recipe-header-img:hover,
#wprm-recipe-card .recipe-header-btn:hover {
  transform: scale(1.05);
}
```

## Notes

- Only newly generated posts get this behavior. The existing cottage-cheese post keeps its old HTML.
- No colors, layout, copy, or other styling touched.
