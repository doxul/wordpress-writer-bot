## Problem

The Net Worth article's "At a Glance" card is built as:

```text
<div border+rounded>
  <h2>{name} at a Glance</h2>   ← first heading in the article
  <table>...</table>
</div>
```

WP TOC plugins insert the TOC immediately before the first heading. Because the first heading lives inside the rounded card, the TOC gets injected inside the card, above the colored bar — making it look like part of the At a Glance section.

## Fix

Split the heading out of the card so it becomes a sibling BEFORE the card wrapper, while keeping the exact same visual look (colored heading bar flush on top of the bordered table).

Resulting structure:

```text
<h2 colored bar, top-corners rounded>{name} at a Glance</h2>   ← first heading (TOC inserts above this)
<div border+rounded-bottom, no top border>
  <table>...</table>
</div>
```

That way the TOC plugin's insertion point is outside the card, and the TOC renders above the entire At a Glance section as requested.

## Technical details

File: `supabase/functions/generate-post/index.ts` (around line 6781–6784).

Change the current single-string append to two siblings:

1. `<h2>` keeps its background color, padding, font styles, and gets `border-radius: 12px 12px 0 0;` plus `margin: 0 0 0 0;`.
2. The wrapping `<div>` keeps the border but uses `border-radius: 0 0 12px 12px;` and `border-top: none;` so it visually butts up against the heading with no seam.
3. The bottom `margin: 0 0 30px 0;` stays on the div so spacing below is unchanged.

No prompt, template, or other section logic is touched. Only the HTML emission for the At a Glance block changes. Listicle, Recipe, Info List, Joke, and Fashion News templates are not modified.

## Verification

- Read the generated HTML of a recent Net Worth post (or generate a fresh one) and confirm the `<h2>` is a sibling before the card `<div>`, not inside it.
- Visually confirm in the WP preview that the colored heading bar still appears flush on top of the table and that the TOC plugin now renders above the heading bar.