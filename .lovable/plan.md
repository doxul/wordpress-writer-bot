## Problem

Two related bugs in `generate-post`'s batched product generation path:

1. **Only 1 paragraph appears** even when the user's `productPrompt` asks for 2.
   - The batched call wraps each user prompt inside a larger structured prompt. The model sometimes returns only one paragraph and we never check/retry.
   - `cleanDescription` collapses whitespace but doesn't validate paragraph count.

2. **The word "Title" appears inside the product description.**
   - The batched parser splits each product block on the literal token `---TITLE---`. When the model returns a different separator (e.g. `Title:`, `TITLE:`, `**Title**`, a new line that just says `Title`), the title line stays glued to the description.
   - `cleanDescription` only strips `TASK N`, `DESCRIPTION_TASK`, `TITLE_TASK`, `PRODUCT N`, `PRODUCT DESCRIPTION` — it does NOT strip a standalone `Title:` / `TITLE` label.

Both happen only in the new batched path (`generateProductsBatched`), which is why earlier per-product code looked clean.

## Fix (future generations only — no DB/WP changes)

### 1. Robust parser for batched output (`generateProductsBatched`, around line 800-830)

Replace the single `split(/---TITLE---/i)` with a tolerant splitter that also accepts:
- `---TITLE---`
- a line whose content is just `Title` / `TITLE` (optionally with `:` or markdown)
- `Title:` / `TITLE:` / `**Title**` / `### Title`

Use the FIRST matching separator in the block. Description = text before it, title = text after.

### 2. Strengthen `cleanDescription` (line 562)

Add a strip rule for stray `Title` / `TITLE` labels that may still appear at the start of a line or end of the description:
- Remove lines that match `^\s*(?:\*\*|#+\s*)?title\b[:\-]?\s*.*$` (case-insensitive) at the end of the description.
- Remove a trailing single line if it has no spaces or is ≤ 60 chars and looks like a leaked product title.

### 3. Enforce 2-paragraph minimum

After `cleanDescription`, count paragraphs (`split(/\n\s*\n/)`). If the user's `productPrompt` mentions "2 paragraph"/"two paragraph" (or always, since templates request it), and we have only 1 paragraph:
- Mark that product for `needsFallback` so `fallbackOne` (per-product `generateProductContentCombined`) regenerates it with the full user prompt verbatim, which is more reliable than the batched envelope.
- Keep MIN_DESC_LEN check as-is.

### 4. Tighten batched prompt instructions (line 772-788)

In the strict format block, add one line: `The description MUST contain exactly TWO paragraphs separated by a blank line, following the per-product DESCRIPTION_TASK exactly.` This reduces how often #3 has to fire.

### 5. Deploy

Deploy `generate-post` only. No DB writes, no WP republish, no template changes.

## Out of scope

- Existing posts on WordPress and existing DB rows (user explicitly excluded).
- Other edge functions, templates, prompts.
- Frontend.

## Verification

After deploy, generate one new test listicle and check:
- Each product description has 2 paragraphs.
- No occurrence of the literal word `Title` as a stray label inside descriptions.
- No `*`/`**` characters (existing sanitizer still runs).
