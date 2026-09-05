# Fix: Paragraph Splitting Lost Again (Source-Scrub Whitespace Collapse)

## What I found
The 3-sentence splitting still runs correctly — it is undone a moment later.

The three posts from the 10:24 run each contain 17 spaced paragraphs, while the same three topics generated at 09:34 had 29-36. The intro of the new Tom Cruise post is one paragraph holding 5 sentences.

Cause: the "source-mention scrub" added with the Wikipedia research change runs *after* the paragraph split and finishes with a whitespace clean-up that replaces every run of 2+ whitespace characters with a single space. That also eats the blank lines between the freshly split paragraphs, so the block emitter sees one long prose run again. The Tom Cruise run logged "Source-mention scrub: removed source-citing sentence(s)" — confirming it touched the text on this run.

## Fix
1. Make the scrub whitespace-safe: collapse only runs of spaces/tabs *within* a line and leave line breaks and blank-line paragraph boundaries intact.
2. Same for the trailing space-before-punctuation clean-up — it must not join lines.
3. Add a safety check right before block emission: if a prose part has no blank-line boundaries but more than 3 sentences, re-run the 3-sentence split so a future post-processing step can never silently flatten the layout again.
4. Nothing else changes: same wording, same sentence grouping, same orphan balancing, same 1em spacing, no prompt or AI changes.

## Verify and repair the three posts
Bump the build tag, redeploy the post generator, then regenerate and republish:
- Tom Cruise
- Jackie Chan
- Shakira

Confirm each live page shows separate spaced paragraphs in the intro and under each heading.

## Technical detail
- File: `supabase/functions/generate-post/index.ts`
  - `scrubSources` (~L10148): replace `.replace(/\s{2,}/g, ' ')` with a per-line collapse (`[ \t]{2,}` → single space) that preserves `\n` / `\n\n`; adjust the `\s+([.,;])` rule to `[ \t]+([.,;])`.
  - Before the `splitToBlocks(...)` calls (~L11607), re-apply `splitProsePer3Sentences` to `articleContent`, `introSectionContent`, `section2Content` as an idempotent guard.
  - Bump `BUILD_TAG` to `v2026-09-05-scrub-preserves-paragraphs`, deploy `generate-post`.
