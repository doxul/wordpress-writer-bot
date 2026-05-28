## Bug

For Pepi Sonuga, Annie Monroe, and Mamoudou Athie posts:
- Intro = 2 paragraphs ✅ (matches prompt)
- Each body H2 section = only 1 paragraph ❌ (prompt asks for 2)

## Root cause

In `supabase/functions/generate-post/index.ts`, `normalizeArticleHeadings()` (lines 3678–3713) handles the case where the AI returns body prose **without** emitting `<h2>` / markdown headings. When that happens, the code parses the outline from the prompt and injects headings before each block.

The buggy line is the injection loop (lines 3699–3708):

```ts
if (blocks.length >= outlineHeadings.length) {
  const rebuilt: string[] = [];
  for (let i = 0; i < outlineHeadings.length; i++) {
    rebuilt.push(`<h2>${outlineHeadings[i]}</h2>\n\n${blocks[i]}`);   // ← 1 block per heading
  }
  if (blocks.length > outlineHeadings.length) {
    rebuilt[rebuilt.length - 1] += '\n\n' + blocks.slice(outlineHeadings.length).join('\n\n');
  }
  out = rebuilt.join('\n\n');
}
```

`blocks` are paragraph blocks (split on blank lines). If the user prompt asks for **2 paragraphs per H2** and there are **N** outline items, the model returns `~2 × N` paragraph blocks. The loop then assigns exactly **one** block to each of the first N−1 headings and dumps every leftover block under the **last** heading. Result: every section except the last shows a single paragraph.

The model likely omits `<h2>` because the user's article prompt asks for prose with paragraph breaks but doesn't strictly require `## headings`, so on the smaller Mistral models the heading tokens get skipped and the post-processor's outline injection kicks in.

## Fix

Single, surgical change to `normalizeArticleHeadings()` — distribute blocks **evenly** across the outline headings instead of 1-per-heading. No template/prompt changes, no behavioural changes when the AI does emit `<h2>` itself.

1. Compute `blocksPerHeading = Math.max(1, Math.round(blocks.length / outlineHeadings.length))`.
2. For each heading `i`, slice `blocks[i*blocksPerHeading .. (i+1)*blocksPerHeading]`, join with `\n\n`, prepend the `<h2>`.
3. Last heading absorbs any remaining trailing blocks (same as today).
4. Add a one-line log: `Outline injection: blocks=X headings=Y → ~Z paragraphs per section` so we can verify in edge-function logs.

### Why this is safe

- Only runs when AI omitted H2s (`!hasH2`) and outline was parsed — same gating as today.
- When the AI does emit H2s (the happy path), code path is untouched.
- When `blocks.length === outlineHeadings.length` (1 paragraph per section requested), behaviour is identical to today (`blocksPerHeading = 1`).
- When `blocks.length < outlineHeadings.length` the existing `if (blocks.length >= outlineHeadings.length)` guard still skips injection.

## Verification

1. Regenerate Pepi Sonuga, Annie Monroe, Mamoudou Athie posts.
2. Confirm each H2 body section now has 2 paragraphs (matching the prompt), intro still has 2.
3. Tail edge logs for the new `Outline injection: blocks=… headings=… → …` line and confirm the math matches.
4. Regenerate a post that already worked (e.g. Tom Cruise) to confirm no regression.
