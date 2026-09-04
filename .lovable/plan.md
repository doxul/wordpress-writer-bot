# Fix Mid-Sentence Break After Abbreviations (e.g. "Gordon Ramsay Sr.")

## What's happening
The paragraph splitter counts sentences by looking for `.`, `!` or `?`. It has no notion of abbreviations, so "His parents, Helen and Gordon Ramsay Sr., ran ..." is treated as ending at "Sr." — the sentence gets cut there and the remainder is pushed into a new paragraph, producing the unwanted break in the Personal Life section.

## Fix
1. Make sentence detection abbreviation-aware in the formatting step:
   - Never end a sentence on common titles/suffixes: Mr., Mrs., Ms., Dr., Prof., Sr., Jr., St., Rev., Hon., Gen., Sgt., Lt., Col., Capt.
   - Never end on single-letter initials ("J. K. Rowling", "George W. Bush").
   - Never end on common inline abbreviations: e.g., i.e., etc., vs., approx., U.S., U.K., No., Est., Inc., Ltd., Co., Jan.–Dec., Mon.–Sun.
   - A sentence only ends when the punctuation is followed by whitespace and a capital letter, a quote, or the end of the text.
2. Keep everything else exactly as it is: same 3-sentence grouping, same orphan balancing (2+2 instead of 3+1), same 1em paragraph spacing, no changes to prompts or anything sent to the AI.
3. Deploy the post generator, then resume the paused bulk job so remaining posts are generated with the corrected formatting.

## Note on the existing preview post
The Gordon Ramsay preview post was written before this fix, so its stored text keeps the bad break. I'll regenerate/republish that one post after the fix so you can confirm the Personal Life section reads correctly.

## Technical detail
- File: `supabase/functions/generate-post/index.ts`
- Replace the `sentenceParts` regex inside `splitProsePer3Sentences` (~L9170) with a scanner that walks the text, stops on `.!?` only when the trailing token is not in an abbreviation/initial list and the next non-space character starts a new sentence.
- Bump `BUILD_TAG` (L4) to `v2026-09-05-abbreviation-safe-sentence-split` and redeploy `generate-post`.
- Resume the paused job via the existing resume path (set `bulk_generation_jobs.status` back to `pending` and re-invoke `bulk-generate`), same as the UI's Resume button.
