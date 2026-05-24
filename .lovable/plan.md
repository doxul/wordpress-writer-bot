## Problem

On posts like `browensgifts.com/gardening-gifts-for-women`, the first few products show extra lines under the description that look like a leaked rewritten title and tagline:

```
A sleek, 9-piece set of heavy-duty garden tools... essentials.

Grenebo Garden Tools Set

Durable gardening essentials with style

[Buy on Amazon]
```

These short lines are emitted by the AI inside the description block (before the `---TITLE---` separator) and then rendered as their own `<p>` paragraphs.

## Root cause

`cleanDescription()` in `supabase/functions/generate-post/index.ts` already tries to pop trailing fragment paragraphs, but the heuristic is too strict:

```ts
const isFragment = last.length <= 60 && wordCount <= 8 && !/[.!?]$/.test(last);
if (!isFragment) break;
```

As soon as the model adds a period to the tagline (e.g. `Durable gardening essentials with style.`), `isFragment` is false and the loop breaks immediately — leaving both the title line and the tagline line in the description. The terminal-punctuation check is the only thing standing between us and a clean output.

Additionally, the batched-output parser passes the raw block to `cleanDescription` only after splitting on `---TITLE---`. If the model emits the title/tagline lines but never writes the separator, those lines are treated as the tail of the description and currently slip past for the same reason.

## Fix

Edit `supabase/functions/generate-post/index.ts` only (no other files touched).

1. **Loosen `cleanDescription` trailing-fragment detection** so it removes leaked title/tagline lines even when they end with `.!?`:
   - A paragraph is a fragment if **either**:
     - `length <= 60 && wordCount <= 8` (regardless of terminal punctuation), **and** it contains no comma and no colon (so we don't eat a real short sentence inside the body), **or**
     - the existing rule (short + no terminal punctuation).
   - Keep the safety cap (max 3 pops, never pop down to zero paragraphs).
   - Require that at least one remaining paragraph is "substantive" (≥ 12 words or ≥ 80 chars) before popping, so a legitimately short two-line description is preserved.

2. **Add a pre-pass that normalises soft line breaks into paragraph breaks** for likely fragment lines. Inside the description, convert a pattern of `…sentence.\n<≤8-word Title Case line>\n<≤8-word line>` into proper `\n\n` separations so the pop logic above can see them as paragraphs. This handles models that emit the leaked title/tagline with single `\n` instead of `\n\n`.

3. **Strengthen the batched-prompt system instructions** in `generateProductsBatched` to spell out exactly what NOT to include after the description:
   - "Do NOT append the product name, a short tagline, a category label, a CTA, or any line shorter than 10 words after the description paragraphs."
   - Re-emphasise that the only thing allowed between the description and `---TITLE---` is a blank line.

4. **No layout, template, prompt-placeholder, or business-logic changes** — only the description sanitiser and one sentence in the batched system prompt are touched. Recipe / joke / fashion / article templates remain locked.

## Verification

- Deploy `generate-post`.
- Generate a new listicle on a test topic with the same template and confirm:
  - Each product card shows only description paragraphs, then the `Buy on Amazon` button.
  - No stray short lines (rewritten brand title, taglines, category labels) appear under the description.
- Spot-check that legitimately short descriptions (2 real sentences) are not over-trimmed.

## Files touched

- `supabase/functions/generate-post/index.ts` — update `cleanDescription` heuristic + small wording tweak in the batched system prompt inside `generateProductsBatched`.
