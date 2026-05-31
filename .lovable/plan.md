The hover CSS failed because the live page does not have `id="wprm-recipe-card"`, so CSS starting with `#wprm-recipe-card ...` will never match.

Plan:
1. Do not change any template design, colors, layout, backgrounds, or font sizing.
2. Keep WordPress theme typography in control of font sizes.
3. Give you corrected hover CSS that targets the classes actually present in the generated post: `.recipe-header-img` and `.recipe-header-btn`.
4. Optional code change: if you want, I can make future generated recipe cards include the stable `id="wprm-recipe-card"` again, so anchor links and old `#wprm-recipe-card` CSS selectors work consistently.

Use this CSS in WordPress Additional CSS now:

```css
.recipe-header-img,
.recipe-header-btn {
  transition: transform .25s ease;
}

.recipe-header-img:hover,
.recipe-header-btn:hover {
  transform: scale(1.05);
}
```

If Kadence/theme CSS overrides transforms, use this stronger version:

```css
.entry-content .recipe-header-img,
.entry-content .recipe-header-btn {
  transition: transform .25s ease !important;
}

.entry-content .recipe-header-img:hover,
.entry-content .recipe-header-btn:hover {
  transform: scale(1.05) !important;
}
```

Technical note: I inspected the live page and found `.recipe-header-img` and `.recipe-header-btn` exist, but `#wprm-recipe-card` does not, which explains why the previous CSS did nothing.