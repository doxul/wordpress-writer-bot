# Proper cons for Listicle 2027 (no more "Check size")

## Why it happens
The pros/cons instruction for Listicle 2027 currently tells the AI: "If a limitation is unknown, tell the reader what to check rather than inventing it." So the small model writes "Check size", "Check weight" instead of real cons.

## Changes
1. Rewrite the cons instruction: each con must be a full, reader-friendly sentence describing a possible drawback, e.g. "Weight might be too much for some shelves", "Size might not fit on smaller walls", "Needs assembly before use". Allowed hedged wording ("might", "may", "could") for drawbacks that follow from the item type or facts (size, weight, material, care, batteries, assembly, fit). Never start with "Check", "Verify", "Confirm", "Make sure", "Look at".
2. Add a con quality checker: reject cons that start with those verbs, are under 4 words, or end half-finished. Rejected cons are dropped; if fewer than 2 remain, the existing one-time repair re-asks for proper cons (with the bad examples shown as what not to do).
3. Small tests: "Check size" and "Verify weight" rejected; "Weight might be too much for small shelves" accepted; product with only check-style cons triggers repair.
4. Deploy; optionally re-fix the existing posts (ask before touching live posts).

## Technical details
- `generate-post/listicle-economy.ts`: edit structured prompt (line ~59), add `isWeakCon()`, filter in parser; `extrasShort` then naturally triggers repair.
- Tests in `listicle-economy_test.ts`.
- Applies to new Listicle 2027 runs (batch and live); other templates untouched.

# Keep the rating / price / category / Read Reviews row on one line

## Why it happens
The row allows wrapping, uses a 10px gap between pills and .95rem text, so on normal content widths "Read Reviews" drops to a second line.

## Changes
- Row no longer wraps on desktop/tablet (`flex-wrap:nowrap`), gap 10px → 6px.
- Text inside pills slightly smaller (.95rem → .85rem) and pill text never breaks (`white-space:nowrap`).
- Pill height and inner padding stay the same, so pills are not smaller.
- Very narrow phones (under ~420px) may still wrap so nothing gets cut off.
- Existing Listicle 2027 posts on QTPie get the updated style re-applied (style block only, content unchanged) after you confirm.

## Technical details
- `generate-post/listicle-2027.ts` lines ~293–294 (`.l27-pills`, `.l27-pill`, `.l27-stars`), plus a small-screen media query.
