# Reduce Mistral input tokens in the three writer calls

The `article`, `intro` and `section2` calls are 68.6% of all Mistral input (108,834 of 158,648 tokens in the last run). This plan cuts what goes into them without changing the locked templates, the instructions, or the published output.

## What each call sends today

Every one of the three prompts is assembled the same way, in this order:

```text
[ research block ]  +  [ template prompt ]  +  [ strict subject guard ]
                                            +  [ strict facts block ]
                                            +  [ net-worth consistency rule ]
```

- `article` gets the **full** research block: up to ~14,000 chars of scraped page text from the Searlo research pages, formatted as `RESEARCH SOURCES: [1] url\ntext ...`.
- `intro` and `section2` get the **digest** of the same sources (per-source 1,400 chars, 4,800 chars total).
- The template text itself is small: content 5,053 chars, intro 975, section 2 435.
- The subject guard, facts block and net-worth rule are appended to all three, identically.

Measured per call in the last run: article 4,516 input tokens/post, intro 2,743, section2 2,636. So for intro and section2 the research text is 80-90% of the payload, not the instructions.

## Findings that create the savings

1. **Variable text sits first.** The research block is prepended, so every prompt starts with per-post text. Mistral prefix caching only rewards an identical leading prefix, which is why cached input is uneven (article 15,616, section2 11,392, and 0 on the extraction calls).
2. **The digest silently falls back to the full block.** If the `RESEARCH SOURCES:` marker is missing, or if the first source alone exceeds the digest cap, the code returns the entire ~14,000-char block instead of the digest. That matches intro averaging 2,743 tokens where the digest should cost roughly 1,300.
3. **Section 2 is FAQ output derived from established facts,** which are already supplied separately in the strict facts block, so it does not need raw source text at digest size.
4. **The guard, facts block and net-worth rule are rebuilt as three separate strings** rather than one shared static suffix.

## Changes

1. Reorder all three prompts to `template prompt + static rules` first, `research` last, so the stable instruction text becomes a cacheable prefix. No wording changes.
2. Fix the digest fallback: when parsing fails or no source fits, hard-truncate to the digest cap instead of returning the full block.
3. Lower the digest for `intro` to 2,400 chars (2 sources max) and for `section2` to 1,200 chars, keeping the facts block intact for both.
4. Reduce the article research cap from 14,000 to 10,000 chars, keeping the per-source ordering as-is.
5. Build the shared static suffix (guard + facts + net-worth rule) once and reuse it across the three calls.

Expected effect, based on the measured run: roughly 4,500-5,500 fewer input tokens per post (about 30-38% off the writer calls, 20-25% off the total), with output length and structure unchanged.

## Verification

- Rerun the same 11 topics as the last two runs, then report before/after: input tokens per label, cached input, output tokens, Searlo credits, failures, average content length, headings present, At-a-Glance completeness, and featured-image hit rate.
- Roll back any step whose posts lose a heading, a bio field, or drop content length by more than 5%.

## Not in scope

- Step 6, the Mistral Batch API opt-in toggle, stays pending.
- Template wording, layout, image logic, bio formats and Searlo cascade order are untouched.
