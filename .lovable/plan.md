## Problem

On the two linked Browens posts, several product descriptions render as a single paragraph instead of the 2 paragraphs your custom prompt asks for.

Root cause: when the AI returns the description as one block (no blank line), the post-AI enforcer `enforceDescriptionLimits` keeps it as one paragraph. The enforcer trims sentences/words correctly, but it never re-splits a single-paragraph output into the paragraph count your prompt specifies (e.g. `2 paragraphs`).

So whenever the model collapses everything into one paragraph (which `ministral-3b` does fairly often after we tightened sentence/word limits), the enforcer faithfully preserves that single paragraph.

## Fix

Make paragraph count a hard guarantee, the same way sentence/word count already is.

1. In `extractProductLimits`, keep detecting `N paragraphs` from the custom prompt (already done). Treat it as the target paragraph count.

2. In `enforceDescriptionLimits` (or a small helper called right after it), after the trim step:
   - If the trimmed result has fewer paragraphs than `limits.paragraphs` (e.g. 1 paragraph but target is 2), redistribute the kept sentences evenly into that many paragraphs, joined by a blank line.
   - If it has more paragraphs than the target, merge extras into the last allowed paragraph.
   - Distribution rule: split sentences as evenly as possible (e.g. 4 sentences → 2+2, 5 sentences → 3+2, 3 sentences → 2+1).
   - If only 1 sentence was kept (rare edge case), leave it as 1 paragraph rather than emitting an empty paragraph.

3. Apply automatically in both paths where `enforceDescriptionLimits` is already called (batched success path and per-product fallback path). No new call sites needed.

4. Logging: extend the existing trim log to also report `paragraphs before -> after` so we can confirm the re-split is happening.

## Not changing

- The locked listicle template, prompts, cache preamble, and custom user prompt are untouched.
- Sentence/word caps remain exactly as configured (max 4 sentences, max 75 words for Browens).
- Mistral cache rates are unaffected — this runs after the model returns.

## Expected result

Future Browens listicles will always render descriptions in exactly the paragraph count your custom prompt requests (2 for the Browens template), with sentence and word limits still enforced.
