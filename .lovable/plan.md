Diagnosis

The issue is in the generated content before it reaches WordPress, not in WordPress rendering.

Evidence from the stored Mamoudou Athie post shows sections like this:

```html
<h2>Mamoudou Athie Net Worth in 2026</h2>
Mamoudou Athie’s estimated net worth...

<h2>Personal Life</h2>
Mamoudou Athie was born...
```

So each H2 has only one plain-text paragraph after it. WordPress then auto-wraps that one block into one `<p>`, which is exactly what appears on the live page.

Why the previous fix did not solve it

The current post-processing only splits a section if it is a single long paragraph with:

- at least 4 sentences, and
- at least 60 words

Most of the Mamoudou Athie sections are only 3 sentences or under 60 words, so the safety check skips them. The model ignored the “2 to 4 short paragraphs” instruction, and the repair logic was too conservative to force the split.

Implementation plan

1. Keep the locked template prompts unchanged.
   - Do not alter the Article/Net Worth template structure or user custom prompts.
   - Fix only the formatting post-processor inside `generate-post`.

2. Replace the current conservative H2 splitter with a stricter section normalizer.
   - For every `<h2>...</h2>` section body that has only one paragraph, split it into two paragraphs when it has at least 2 usable sentences.
   - Prefer a natural midpoint sentence boundary.
   - Skip tables, lists, FAQ blocks, videos, and styled custom HTML blocks.

3. Preserve already-good content.
   - If a section already has 2+ paragraphs, leave it untouched.
   - If a section is too short to split cleanly, leave it as-is rather than creating awkward fragments.

4. Add logging so this is visible next time.
   - Log how many H2 sections were found.
   - Log how many were already multi-paragraph.
   - Log how many were split.
   - Log how many were skipped because they were too short or contained protected markup.

5. Deploy and verify with a fresh generation.
   - Regenerate a test article such as Mamoudou Athie.
   - Confirm the stored content contains blank-line-separated paragraphs under each H2.
   - Confirm the published page renders multiple paragraphs per section.