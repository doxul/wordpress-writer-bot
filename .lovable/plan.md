

## Fix: WordPress Adding `<br>` Tags Inside Recipe Buttons

**Root Cause:** WordPress's `wpautop` filter automatically converts line breaks in HTML content to `<br>` tags. The current button HTML spans multiple lines, so WordPress inserts `<br>` tags inside the `<a>` elements and between buttons, creating unwanted gaps/spacing.

**Evidence:** The live page HTML shows `<br>` tags appearing inside each button link element.

### Change

**File: `supabase/functions/generate-post/index.ts` (lines 854-867)**

Collapse the entire button block onto a single line so WordPress has no newlines to convert:

```typescript
fullContent += `<style>
.recipe-buttons{display:flex;gap:12px;margin:24px 0;flex-wrap:wrap;}
.recipe-btn{display:inline-flex;align-items:center;gap:8px;background:#000;color:#fff;text-decoration:none;padding:10px 14px;border-radius:4px;font-weight:600;font-size:14px;transition:all .2s ease;border:none;}
.recipe-btn:hover{background:#333;}
.icon{display:flex;align-items:center;}
.icon svg{width:16px;height:16px;fill:#fff;}
</style>
<div class="recipe-buttons"><a href="#wprm-recipe-card" class="recipe-btn"><span class="icon"><svg viewBox="0 0 24 24"><path d="M5 20h14v-2H5v2zm7-18v10l4-4 1.4 1.4L12 16.8 6.6 9.4 8 8l4 4V2z"/></svg></span> Jump to Recipe</a><a href="#wprm-recipe-video" class="recipe-btn"><span class="icon"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></span> Jump to Video</a><a href="javascript:window.print()" class="recipe-btn"><span class="icon"><svg viewBox="0 0 24 24"><path d="M6 9V2h12v7H6zm12 2h2v7h-4v4H8v-4H4v-7h2v5h12v-5z"/></svg></span> Print Recipe</a></div>\n\n`;
```

All button HTML on one line — no newlines for WordPress to convert to `<br>`. Then redeploy the `generate-post` edge function.

