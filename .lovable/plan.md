# Fix extra trailing text in product descriptions

## What's happening

On posts like `gifts-for-older-women-ideas`, each product shows the intended description followed by 3 leftover lines, e.g.:

```
A stylish, durable mug set keeps memories warm...
—FABRIC FOCUS—
Fabulous Mugs Set
Elegant mugs for women's birthday gifts
```

Root cause is in `supabase/functions/generate-post/index.ts`, in the batched product parser (~lines 880–930):

- The system prompt asks the model to output `<description>` then `---TITLE---` then `<short rewritten title>`.
- Ministral-3b sometimes ignores that separator and instead emits its own decorative format: an em-dash-wrapped CATEGORY label, then the short title, then a small tagline.
- The current title separator regex (`sepRegex`) doesn't match `—FABRIC FOCUS—`, so the entire block (including the short title + tagline) is taken as the description and written to the post.
- `cleanDescription` only drops ONE trailing short line, so two of the three leftover lines still slip through.

## Fix (generator only — templates, layout, prompts untouched)

1. **Extend the batched-parser separator** in `generate-post/index.ts` so an em/en-dash-wrapped uppercase label line (e.g. `—FABRIC FOCUS—`, `--SECTION--`, `–HEADING–`) is also treated as a title separator. Everything after it is treated as the rewritten title block; only the first short line of that block becomes the title.

2. **Harden `cleanDescription`**:
   - Strip any line that is a dash-wrapped label (`/^[ \t]*[—–-]{1,3}\s*[A-Z][A-Z0-9 '&\-]+\s*[—–-]{1,3}[ \t]*$/`).
   - If a dash-wrapped label appears mid-description, cut the description at that point.
   - Change the existing "drop trailing short non-sentence line" logic to iterate (pop multiple trailing label/title/tagline-style lines), capped at 3 pops so legit short final sentences aren't eaten.

3. **Tiny prompt nudge** in the batched system block (no structural change): add one short line after the OUTPUT FORMAT spec — `Do NOT add category labels, headings, or taglines. The description is plain prose only.` Keeps output identical for compliant runs; reduces the rate of malformed batches.

No changes to: listicle layout/HTML assembly, intro prompt, product prompt template, title prompt, Amazon search, selection logic, models, retry/auto-pause, or any other template.

## Verification

- Deploy `generate-post`.
- Run a small bulk job (5–10 posts) on a gift-style topic.
- Inspect generated `posts.content` for any of: `—`, `--`, all-caps short lines, or trailing 1–3 word lines after each product description. Should be none.
- Confirm batched-parse logs still show "Batched product call succeeded" with similar fallback rate as before.

## Already-published posts

Existing published posts with the leaked text are not auto-fixed. If you want, I can add a follow-up step to scan `posts` for the dash-label pattern and either (a) clean the stored HTML in place, or (b) regenerate and republish them. Let me know if you want that and which sites to target.
