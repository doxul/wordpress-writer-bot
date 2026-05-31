## Problem

On the live post (https://www.reciperummage.com/cottage-cheese-recipe/), font-size rules added in **Appearance → Customize → Additional CSS** don't take effect on the recipe header text.

## Root cause

The injected default `<style>` block lives inside the post body (it's emitted as part of the `headerBlock` HTML). The browser parses it *after* the WP theme + Customizer "Additional CSS" in `<head>`. Both the user's rule and our default use the same selector specificity (`#wprm-recipe-card .recipe-header-title`), so the later one — ours — wins. Result: user CSS gets overridden by our defaults.

## Fix (one-line change in `supabase/functions/generate-post/index.ts`, line 3270)

Lower the specificity of our default font-size rules so any `#wprm-recipe-card …` rule the user writes in Additional CSS beats them. Keep hover/transition rules as they are.

Change the injected `<style>` from:

```css
#wprm-recipe-card .recipe-header-title{font-size:1.6rem;}
#wprm-recipe-card .recipe-header-rating{font-size:0.85rem;}
#wprm-recipe-card .recipe-header-desc{font-size:0.95rem;}
#wprm-recipe-card .recipe-header-btn{font-size:0.8rem;}
#wprm-recipe-card .recipe-header-img{transition:transform .25s ease;}
#wprm-recipe-card .recipe-header-img:hover{transform:scale(1.05);}
#wprm-recipe-card .recipe-header-btn{transition:transform .2s ease;}
#wprm-recipe-card .recipe-header-btn:hover{transform:scale(1.05);}
```

to:

```css
.recipe-header-title{font-size:1.6rem;}
.recipe-header-rating{font-size:0.85rem;}
.recipe-header-desc{font-size:0.95rem;}
.recipe-header-btn{font-size:0.8rem;}
.recipe-header-img{transition:transform .25s ease;}
.recipe-header-img:hover{transform:scale(1.05);}
.recipe-header-btn{transition:transform .2s ease;}
.recipe-header-btn:hover{transform:scale(1.05);}
```

After deploy, this WP Additional CSS will now actually take effect on new posts:

```css
#wprm-recipe-card .recipe-header-title { font-size: 2rem; }
#wprm-recipe-card .recipe-header-desc  { font-size: 1rem; }
#wprm-recipe-card .recipe-header-btn   { font-size: 0.9rem; }
```

## Notes

- Hover/transition rules are unaffected — no specificity battle there.
- The existing published cottage-cheese post will **not** retroactively change; only newly generated posts include these classes. To control the existing one right now, the user can target it with the same low-specificity selectors (`.recipe-header-title { … }`) in Additional CSS — but that post doesn't have the classes yet, so it needs to be regenerated to be controllable.
- No colors, layout, copy, or other styling touched.
