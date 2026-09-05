# Confirm model used, and fix FAQ formatting

## What I checked

The last bulk run (9 posts, finished today 09:32 UTC) used **Ministral 3 8B** for all text — intro paragraph, headings text and the FAQ section. Every one of the 9 posts is recorded against that model, so the swap is working.

The FAQ problem is confirmed in the saved content. In the Tom Cruise post the FAQ block comes out like this:

```text
Frequently Asked Questions About Tom cruise      <- proper heading
1. How much is Tom Cruise's net worth in 2026? Tom Cruise's net worth is $600 Million.   <- plain paragraph, question + answer merged
His wealth stems from decades in Hollywood...    <- plain paragraph
2. Where was Tom Cruise born, and what is his nationality?   <- plain paragraph, not a heading
Tom Cruise was born in Syracuse, New York...
```

So the writer returns the questions as ordinary numbered text instead of headings, and sometimes glues the first sentence of the answer onto the question line. Nothing downstream repairs it, which is why the FAQs look flat on the three pages you sent.

## The fix

Add a deterministic FAQ formatter that runs after the text comes back from the AI and before the section is turned into blocks. No prompt changes, no new AI calls.

For the FAQ section only, it will:

1. Detect question lines — a numbered lead-in (`1.`, `2)`, `Q1:`) and/or a line ending in `?`, or a `**bolded**` question line.
2. Strip the leading number and any leftover `**` marks.
3. If the question line also carries the start of the answer (text after the `?`), split it: question stays on the heading, the trailing sentences become the first answer paragraph.
4. Emit each question as its own heading and each answer as normal paragraphs, keeping the existing 3-sentence paragraph splitting and 1em spacing for long answers.
5. If a chunk cannot be read as a question/answer pair, it is left exactly as it is today — the formatter never drops or rewrites content.

Questions will be rendered one level below the section title ("Frequently Asked Questions About X" stays the section heading), which is the correct structure for search engines and for FAQ rich results. Say the word if you'd rather have them at the same size as the section title.

Then I will regenerate and republish the three posts you linked so you can see the corrected layout, and all future posts get it automatically.

## Technical detail

- `supabase/functions/generate-post/index.ts`: new `formatFaqProse(text)` helper placed next to `splitProsePer3Sentences` (~L9279). Applied to `section2Content` only, replacing the current `section2Content = splitProsePer3Sentences(section2Content)` at L9385.
- Output is marker-based: questions emitted as `<h3>` lines so the existing `splitToBlocks(section2Content, ...)` call at L11306 keeps producing valid Gutenberg blocks (`wp:heading` for questions, `wp:paragraph` for answers) — Mediavine block structure stays intact.
- Wrapped in try/catch returning the untouched input on any error, same defensive pattern as the sentence splitter.
- Bump `BUILD_TAG` to `v2026-09-05-faq-heading-formatter`, deploy `generate-post`, then republish WordPress posts 122037 (Tom Cruise), 122029 (Pepi Sonuga) and the third linked post.
