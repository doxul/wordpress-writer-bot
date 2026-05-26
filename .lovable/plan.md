# Fix net worth article formatting: hashes, missing H2s, echoed outlines

## Problem (confirmed on live posts)

Looking at the Tom Cruise and Shakira posts, the AI is doing two bad things in the article body:

1. **Echoing the outline verbatim** at the top of the body, e.g.
   ```
   ### Outline
   1. Tom Cruise Net Worth in 2026
   2. Personal Life
   3. Career Beginnings
   ...
   ```
   Then writing the paragraphs underneath with **no per-section headings**.

2. **Emitting markdown `##` / `###` headings** instead of HTML `<h2>` (e.g. Jackie Chan post), so the literal `#` characters render in WordPress.

We need to (a) stop the model doing this and (b) defensively clean it up if it slips through.

## Scope

Only the `article` template branch in `supabase/functions/generate-post/index.ts` (net worth / bio / explainer). Listicle, recipe, info list, joke, fashion news are untouched.

## Changes

### 1. Tighten the `article` system prompt (lines ~1804–1829)

Add an explicit OUTPUT FORMAT block:

- Headings MUST be emitted as raw HTML `<h2>...</h2>` tags — never markdown `#`, `##`, `###`, never bold-as-heading, never `H2:` labels.
- Do NOT print the outline as a list anywhere in the output. The outline is a structural instruction, not content. The only place outline items may appear is inside the `<h2>` tag that opens each section.
- Each H2 section = one `<h2>` followed by 2–4 `<p>`-free plain prose paragraphs (paragraphs stay as blank-line separated text; existing pipeline wraps them).
- Forbidden tokens at any position: a line starting with `#`, a line `Outline`, a numbered list whose items are section names.

### 2. Post-process `articleContent` after `cleanAIContent` (around line 5546)

Add a new helper `normalizeArticleHeadings(text, outlineHeadings?)` that runs right after `cleanAIContent(aiResults[0])`:

- **Strip echoed outline block.** Detect and remove:
  - A heading line containing only the word "Outline" (with optional leading `#`s or `**`).
  - A subsequent contiguous numbered list (`1.`, `2.` … or `1)` etc.), stopping at the first blank line followed by prose.
- **Convert markdown headings to `<h2>`.** Any line matching `^#{1,6}\s+(.+)$` becomes `<h2>$1</h2>`. (We collapse all levels to h2 — matches existing "headings are h2" rule.)
- **Strip residual leading `#` artifacts.** Lines like `\### Outline` (escaped hash) or `### ` left mid-paragraph get cleaned.
- **Inject missing H2s when outline was echoed but body has none.** If the AI emitted the outline list and then plain prose with zero `<h2>` tags, split the body into N paragraphs/blocks matching the outline length and prepend each block with `<h2>{outlineItem}</h2>`. This recovers the Tom Cruise / Shakira case without re-generating.
- **Idempotent + safe.** If there's no outline and no markdown headings, the function returns text unchanged.

### 3. Extend `cleanAIContent` (line 3619)

Add two lines:
- Strip escaped markdown headings: `.replace(/^\\#{1,6}\s+/gm, '')` (handles `\###` from the Tom Cruise example).
- Strip stray leading `#` runs left over from broken headings.

Keep all existing replacements untouched.

### 4. Source the outline for the post-processor

The outline list is already part of `headingPrompt` / `articlePrompt` user template. Parse it once before generation:
- Regex over the filled article prompt for lines like `^\s*\d+[.)]\s+(.+)$` inside an "Outline" section, or any line block listing the H2 names.
- Pass the resulting `string[]` into `normalizeArticleHeadings`.

If parsing fails (different template), pass `undefined` and the function still handles markdown→h2 conversion and outline-echo stripping; it just can't auto-inject missing H2s.

## Out of scope

- Listicle / recipe / info list / joke / fashion news templates.
- Republishing existing posts (only new generations are fixed; user can re-run bulk if they want).
- Changing the user's template prompts in the DB — only the system prompt and post-processor change.

## Files

- `supabase/functions/generate-post/index.ts` — article system prompt (~1804), `cleanAIContent` (~3619), new `normalizeArticleHeadings` helper, call site after `aiResults[0]` (~5546).
