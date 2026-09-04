# Break Article Text Into 3-Sentence Paragraphs (1em Spacing)

## Goal
Right now the intro and each heading section arrive as one long block of text. After the AI text is received, split prose into paragraphs every 3 sentences and give each paragraph 1em bottom spacing. No prompt changes, no new AI instructions, no other behaviour changes.

## What changes
Formatting only, inside the Net Worth / article template assembly step in the post generator:

1. Add a small post-processing helper that takes a prose block and inserts a paragraph break after every 3rd sentence.
   - Only touches plain prose. Headings (`<h2>`), lists, tables, iframes, images, the Net Worth box, At-a-Glance, social profiles and FAQ markup are left untouched.
   - Existing paragraph breaks are respected: a paragraph shorter than 4 sentences is left as-is; longer ones are chunked into groups of 3 sentences.
   - Sentence detection uses the same `. ! ?` boundary logic already used by the existing section auto-split.

2. Apply it to the three prose sources right before block emission: intro content, main article content, and the second (post-FAQ-heading) section.

3. Emit each resulting paragraph with `margin-bottom: 1em` so the visual gap is 1em (the intro keeps its existing spacing rule, upgraded to 1em).

## Notes
- The existing "at least 2 paragraphs per H2 section" auto-split stays; the new 3-sentence chunking runs after it and simply subdivides further where needed.
- Output stays valid Gutenberg blocks: each paragraph becomes its own `wp:paragraph` block, which also keeps Mediavine in-content ad slots working.
- Nothing sent to the AI changes, and no prompts or templates are edited.

## Technical detail
- File: `supabase/functions/generate-post/index.ts`
- New helper `splitProsePer3Sentences(html)` placed near the existing section auto-split (~line 9122).
- Called on `introSectionContent`, `articleContent`, `section2Content` just before the `splitToBlocks(...)` calls (~lines 11031-11042).
- `splitToBlocks` gets `margin-bottom:1em` as the `paragraphExtraStyle` for those three parts.
- Bump `BUILD_TAG` and redeploy the function.
