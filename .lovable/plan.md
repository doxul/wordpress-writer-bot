## Goal

Two small, surgical additions to the recipe-card header in `supabase/functions/generate-post/index.ts` (lines ~3267–3281). Nothing else changes — no colors, no backgrounds, no layout, no copy.

## Change 1 — Make font sizes WordPress-controllable

Add semantic class names to the four text elements so WP Additional CSS can override their `font-size`:

| Element | Class added |
|---|---|
| Title `<h2>` | `recipe-header-title` |
| Stars + "X from Y votes" line | `recipe-header-rating` |
| Tagline `<p>` | `recipe-header-desc` |
| Action buttons (all 3) | `recipe-header-btn` |

The existing inline `font-size` stays as the default. We inject a tiny `<style>` block right before the header that re-declares the same font-sizes using the new classes with a slightly more specific selector (`#wprm-recipe-card .recipe-header-title { font-size: 1.6rem; }` etc.). Because the WP theme's Additional CSS loads after this, any rule the user writes in **Appearance → Customize → Additional CSS** wins.

After deploy you'll be able to do:
```css
#wprm-recipe-card .recipe-header-title { font-size: 2rem; }
#wprm-recipe-card .recipe-header-desc  { font-size: 1rem; }
#wprm-recipe-card .recipe-header-btn   { font-size: 0.9rem; }
```

## Change 2 — Hover effects on image and buttons

Baked into the same injected `<style>` block, no class changes needed beyond what's added above plus a `recipe-header-img` class on the `<img>`:

```css
#wprm-recipe-card .recipe-header-img {
  transition: transform .25s ease;
}
#wprm-recipe-card .recipe-header-img:hover {
  transform: scale(1.05);
}
#wprm-recipe-card .recipe-header-btn {
  transition: transform .2s ease;
}
#wprm-recipe-card .recipe-header-btn:hover {
  transform: scale(1.05);
}
```

That's it — just a 5% scale on hover for image and buttons. No color, border, or background changes.

## Out of scope (explicitly NOT touching)

- Colors, backgrounds, borders, padding, margins, layout, flex rules
- The stars SVGs, the rating text wording, the button labels/icons
- Existing published posts (they keep their old HTML; only new posts get the classes)
- Times row, badges, ingredients, instructions, notes — none of those