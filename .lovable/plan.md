## Plan

Fix product descriptions so every listicle product is capped at **max 4 sentences** and **max 75 words total**, without removing the Mistral cache preamble.

## What I found

- The Browens page confirms the issue: several products exceed 4 sentences and/or 75 words.
- The current prompt tail helps, but it still trusts the model to obey the limit.
- The batch parser currently accepts any description that is long enough and has 2 paragraphs; it does **not** reject, trim, or repair descriptions that exceed the custom sentence/word limits.
- Cache can stay intact because Mistral cache is based on the stable shared/system prefix; adding deterministic post-processing after the AI response does not affect cache rates.

## Changes to make

1. **Extract limits from the custom product prompt**
   - Reuse the existing regex logic, but turn it into a structured helper that detects:
     - max word count, e.g. `75 words`
     - sentence range or sentence max, e.g. `4 sentences`, `4-5 sentences`
     - paragraph count, e.g. `2 paragraphs`
   - For your requested rule, enforce `max 4 sentences` and `max 75 words` for product descriptions.

2. **Deterministically trim every product description after AI generation**
   - Add a sanitizer/enforcer that runs after `cleanDescription()`.
   - It will:
     - split text into sentences
     - keep only the first allowed sentences
     - stop before exceeding the max word count
     - preserve paragraph breaks where possible
     - remove extra trailing content if the model rambles
   - This means even if the AI ignores the prompt, the final saved/published text cannot exceed the limits.

3. **Apply the enforcer to both generation paths**
   - Batched product descriptions.
   - Per-product fallback descriptions.
   - This matters because the logs showed batched outputs sometimes fall back per product, and those fallback calls can also overrun.

4. **Keep cache rates**
   - Do not remove or bypass the cache preamble.
   - Keep the hard-limits tail at the end of the batched prompt.
   - Post-processing happens after Mistral returns, so it does not reduce cache eligibility.

5. **Add logging for visibility**
   - Log when a product description is trimmed, including before/after sentence and word counts.
   - This confirms the guardrail is actually catching overruns.

## Expected result

Future Browens listicles will still use your custom prompt and still hit the Mistral cache, but the final product description text will be mechanically capped to **no more than 4 sentences and 75 words** per product.