# Fix paragraph breaks in the middle of numbers and titles

## What actually happened

The earlier fix stopped breaks after name abbreviations (Sr., Dr., Mrs.). Both new cases are a different trigger: a full stop followed by a **number**.

Confirmed in the stored text of both posts:

- Shakira, Business Ventures: `...tracks like Bzrp Music Sessions, Vol.` | new paragraph | `53, remains a major income source.` — "Vol." is not on the abbreviation list, and the "53" after it counts as the start of a new sentence.
- Rihanna, Assets Owned: `...and a $1.` | new paragraph | `5 million Bentley Continental GT.` — the amount was written as `$1. 5 million` (a stray space inside the figure), so the same rule fired.

So the paragraph splitter currently treats a digit as a valid sentence opener. Anything like "Vol. 53", "No. 7", "Part. 2", "p. 14" or a money figure with a stray space gets cut in half.

(Separate, unrelated to the breaks: the Rihanna text repeats "$1.4 Billion" for a mansion, a penthouse and a car — the writer echoed the net worth into every price. Tell me if you want that tackled too; it is not part of this fix.)

## The fix

1. A full stop is no longer a sentence end when the next thing after it is a digit. Sentences still break normally on a capital letter or an opening quote.
2. Add the abbreviations that commonly precede numbers to the existing list: vol, vols, no, nos, pp, p, ch, chap, fig, sec, art, para, ed, eds, ver, ep, s (season).
3. Apply the same two changes to the repair tool used on already-published posts, so both stay in sync.
4. Give the repair tool a rejoin pass: when a paragraph starts with a digit and its wording continues the previous paragraph (previous one ends in a number or one of those abbreviations followed by a full stop), merge the two back into one paragraph with the original wording untouched.
5. Run the repair on the Shakira and Rihanna posts and push them back to the site, then spot-check both sections on the live pages.

## Checks before calling it done

- "Bzrp Music Sessions, Vol. 53" and "$1. 5 million" stay in one paragraph.
- Normal sentence breaks, the 3-sentence grouping and the 1em spacing all behave exactly as now.
- A sentence that genuinely starts with a year ("...in 2026. 2027 looks bigger.") is the only case that will now stay joined — acceptable and rare.

## Technical notes

- `supabase/functions/generate-post/index.ts`, `sentenceParts` inside `splitProsePer3Sentences` (~L9866): drop `0-9` from the `nextChar` opener class and extend `ABBREVIATIONS`.
- `supabase/functions/repair-post-paragraphs/index.ts`: identical scanner change, plus a merge pass over consecutive `wp:paragraph` blocks before the existing split pass.
- Bump `BUILD_TAG`, deploy `generate-post` and `repair-post-paragraphs`, then repair + republish posts `864e121f` (Shakira) and `e30d7b2a` (Rihanna).
