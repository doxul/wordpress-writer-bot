# Reduce Mistral input tokens in the three writer calls

The `article`, `intro` and `section2` calls are 68.6% of all Mistral input (108,834 of 158,648 tokens in the last run). This plan cuts what goes into them without changing the locked templates, the instructions, or the published output.

## Exactly what each prompt contains today

Assembly order is identical for all three calls:

```text
[ research block ] + [ template prompt ] + [ strict subject guard ]
                                         + [ strict facts block ]
                                         + [ net worth figure rule ]
```

Sizes measured on the net-worth template:

| Piece | Size | Necessary? |
|---|---|---|
| Research block (article) | up to 14,000 chars, 5 pages x 3,500 | Needed, but it is raw HTML-stripped page text, mostly boilerplate |
| Research digest (intro, section2) | 4,800 chars, per source 1,400 | Oversized for what these two calls write |
| Template prompt: content | 5,053 chars | Locked, identical every post - cacheable |
| Template prompt: intro | 976 chars | Locked |
| Template prompt: section 2 | 436 chars | Locked |
| Strict subject guard | ~180 chars | Keep, prevents famous-namesake substitution |
| Strict facts block | ~250 chars, 4 lines max | Keep, cheapest accuracy in the whole pipeline |
| Net worth figure rule | ~640 chars | Keep for article and section2; unnecessary for intro-only text |

The research block is the only large, per-post, low-density piece. Pages are fetched, tags stripped, then hard-cut at 3,500 chars per page, so what reaches Mistral is the first 3,500 characters of each page in document order - which on a celebrity site is navigation labels, category lists, related-post titles and cookie text before the biography starts.

## Findings that create the savings

1. **Low-density research text.** Page text is truncated by position, not by relevance. Sentence-level filtering to lines that mention the subject or a money/date/place token keeps the useful ground truth at a fraction of the size.
2. **Variable text sits first.** The research block is prepended, so every prompt begins with per-post text. Mistral prefix caching only rewards an identical leading prefix, which is why cached input is uneven (article 15,616, section2 11,392, extraction calls 0).
3. **The digest silently falls back to the full block.** If the `RESEARCH SOURCES:` marker is missing, or if the first source alone exceeds the digest cap, the code returns the whole ~14,000-char block. This matches intro averaging 2,743 tokens where the digest should cost about 1,300.
4. **Section 2 writes FAQs from established facts,** which are already supplied in the strict facts block and the net-worth figure, so it does not need digest-sized source text.
5. **The guard, facts block and net-worth rule are rebuilt as three separate strings** instead of one shared static suffix.

## Changes

1. Filter research page text by relevance before capping: keep sentences containing the subject name or a money, year, place or family token; drop nav and boilerplate lines. Cap per page at 2,000 chars of filtered text, total 10,000.
2. Reorder all three prompts to `template prompt + static rules` first and `research` last, so the stable instruction text forms a cacheable prefix. No wording changes.
3. Fix the digest fallback: when parsing fails or no source fits, hard-truncate to the digest cap instead of returning the full block.
4. Lower the digest to 2,400 chars for `intro` and 1,200 chars for `section2`, keeping the strict facts block intact for both.
5. Drop the net-worth figure rule from the intro call only (intro has no per-year earnings section), and build the shared static suffix once for the other calls.

Expected effect from the measured run: roughly 5,000-6,500 fewer input tokens per post, about 35-45% off the writer calls and 25-30% off the total, with output length and structure unchanged.

## Verification

- Rerun the same 11 topics used in the last two runs, then report before/after: input tokens per label, cached input, output tokens, Searlo credits, failures, average content length, all six headings present, At-a-Glance completeness, and featured-image hit rate.
- Roll back any step whose posts lose a heading, lose a bio field, or drop content length by more than 5%.

## Not in scope

- Step 6, the Mistral Batch API opt-in toggle, stays pending.
- Template wording, layout, image logic, bio formats and Searlo cascade order are untouched.
