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
