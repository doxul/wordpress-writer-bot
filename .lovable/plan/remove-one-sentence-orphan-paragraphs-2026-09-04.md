# Remove One-Sentence Orphan Paragraphs

## What I found
The “small lines” are not HTML lines, borders, separators, or ad elements. The live post contains normal paragraph blocks with no border styling, but the current sentence splitter can leave a single sentence in its own paragraph:

- Intro: `3 sentences / 1 sentence / 3 sentences`
- Career Beginnings: `2 / 2 / 1 / 2 sentences`

This happens because prose is split into groups of three while existing paragraph boundaries are preserved, leaving a one-sentence remainder in some sections.

## Fix
1. Add a formatting-only orphan-balancing pass after the existing 3-sentence split.
2. Within each uninterrupted prose section, merge or redistribute a one-sentence paragraph with an adjacent paragraph:
   - Prefer merging it with a neighboring 1–2 sentence paragraph.
   - If both neighbors already have 3 sentences, move one sentence from a neighboring paragraph so the result is `2 + 2`, not `3 + 1`.
3. Keep every sentence, its order, headings, lists, tables, images, At-a-Glance content, prompts, and AI calls unchanged.
4. Continue emitting each result as a separate Gutenberg paragraph with `margin-bottom:1em` for ad compatibility.
5. Apply the corrected formatting to the Laurent and Arry Bourgeois post and republish it, then verify the live intro and Career Beginnings section contain no one-sentence paragraph.

## Technical detail
- Update only the article formatting pipeline in `supabase/functions/generate-post/index.ts`.
- Balance adjacent plain-prose chunks without crossing headings or protected markup.
- Bump the function build tag and deploy the post generator.
- Update and republish the existing affected post through its current publishing path.
