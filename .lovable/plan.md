## What I found

I fetched the published HTML of `banana-food-recipe` and compared it to the current source of `supabase/functions/generate-post/index.ts`:

**Published HTML (banana post):**
- Section headings render with `padding:24px 32px 8px 32px` and **no** `margin:0`.
- Group wrappers render with `padding-top:8px` and **no** `margin-top:0;margin-bottom:0`.
- `<ul class="wp-block-list">` and every `<li>` have **no** inline `style` attribute at all.

**Current source code (already edited last turn):**
- `cardHeadingStyle` → `padding:20px 32px 12px 32px;margin:0;…` ✅
- `wpGroup` → `margin-top:0;margin-bottom:0;padding-top:0;…` ✅
- `wpListItem(_, true)` → injects `style="list-style:none;…"` on `<li>` ✅
- `wpList(_, _, true)` → injects `style="list-style:none;margin:0;padding:0;"` on `<ul>/<ol>` ✅

So the source is correct, but the published post does **not** reflect any of those edits. This means one of two things is happening:

1. **The post was generated before the new edge-function version took effect.** The bulk job that's running was claimed earlier with an older `generate-post` worker still warm. Auto-deploy ships new code, but the in-flight job batch can keep running the previous version until workers cycle.
2. **WordPress's block parser is stripping inline `style` from `<ul>`/`<li>` inside `wp:list` blocks.** Gutenberg sometimes re-serializes list blocks from attributes and drops inline styles on the raw tags. (The heading + group still render their inline styles, so this would only explain the bullets — not the heading/gap.)

Given the heading and group changes are also missing, **#1 is the dominant cause**. The bullets piece may *also* need #2 for safety.

## Proposed plan

### Step 1 — Confirm the new code is actually serving
- Generate a single fresh test post (any recipe topic) via the "Generate" button **after** a fresh deploy of `generate-post`, not via the long-running bulk job.
- Inspect the rendered HTML and look for:
  - `padding:20px 32px 12px 32px;margin:0;` on each section `<h2>`
  - `margin-top:0;margin-bottom:0;padding-top:0` on each `wp-block-group`
  - `style="list-style:none;…"` on every `<li>` inside Ingredients/Directions/Equipment

If the test post shows the new styles, the existing bulk job just needs to be **restarted** (cancel + restart from history) so new topics use the redeployed worker. Old posts already generated keep the old HTML unless republished.

### Step 2 — Harden against WP block-parser stripping
Even after #1, the Gutenberg `wp:list` parser can sometimes strip raw inline `style` on `<ul>`/`<li>` because it owns serialization for list blocks. Two small belt-and-suspenders edits in `supabase/functions/generate-post/index.ts`:

a. **Switch recipe lists to `wp:html`** instead of `wp:list`. A new helper `wpRawList(items, ordered, plain)` would emit:
```
<!-- wp:html -->
<ul style="list-style:none;margin:0;padding:0;">…</ul>
<!-- /wp:html -->
```
`wp:html` blocks are passed through verbatim and never re-serialized, so the inline `list-style:none;` and the `<li style="list-style:none;display:flex;…">` survive. Used only for the three recipe sections (Ingredients, Directions, Equipment); Notes lists keep `wp:list`.

b. **Add a `::marker` killer via a tiny inline `<style>` block** prepended once inside the recipe card, scoped to `#wprm-recipe-card`:
```html
<style>
#wprm-recipe-card ul, #wprm-recipe-card ol { list-style:none !important; margin:0 !important; padding:0 !important; }
#wprm-recipe-card li { list-style:none !important; margin:0 0 8px 0 !important; padding:0 !important; display:flex; align-items:flex-start; }
#wprm-recipe-card li::marker { content:'' !important; }
#wprm-recipe-card .wp-block-group { margin-top:0 !important; margin-bottom:0 !important; }
#wprm-recipe-card h2.wp-block-heading { margin:0 !important; }
</style>
```
This guarantees the theme cannot re-introduce bullets/numbers or vertical gap regardless of how WP serializes the blocks.

### Files touched
- `supabase/functions/generate-post/index.ts` — add `wpRawList` helper, swap three call sites (lines ~3296, 3305, 3313), prepend the `<style>` block once before the section headings start.

## Out of scope
- Republishing the already-published banana post (it was generated with the old code; only new posts get the fix).
- Other templates, prompts, or recipe JSON schema.
- WP theme CSS on the site itself.

## How to verify after build
1. Generate one new test recipe via the single-post Generate button.
2. View source of the new post — confirm:
   - No `padding:24px 32px 8px 32px` anywhere (old value gone).
   - Each `<li>` in Ingredients/Directions/Equipment has `style="list-style:none;…"`.
   - `<style>#wprm-recipe-card …</style>` is present at the top of the card.
3. Then cancel + restart the bulk job so subsequent topics use the new renderer.
