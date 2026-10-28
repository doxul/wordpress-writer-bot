# One sentence = one numbered step in Directions

## What changes
- Right now each direction step can hold several sentences, shown on separate lines under one number.
- After the change, every sentence gets its own numbered step: 1, 2, 3 and so on, counting up through the whole Directions section.
- The 2em text spacing and 3em heading spacing stay as they are.

## Where it applies
1. **Recipe template (all future posts):** the recipe card splits each step's text into sentences and numbers every sentence as its own step. This covers live generation and bulk/batch runs, since both build posts with the same template.
2. **Cinnabon post on WordPress:** rebuild only its Directions section, one sentence per numbered step, keeping the same styling. Nothing else in the post changes.

## Safeguards
- Common abbreviations and numbers ("approx.", "Fig.", "350°F.", "1.5 cups") should not cause a split mid-sentence. The existing tested sentence splitter handles this.
- Very short fragments (under about 3 words) join the step before them, so you don't get steps like "Enjoy!" by themselves. Say if you'd rather keep those as their own steps.

## Technical details
- In `generate-post/index.ts`, change the Directions builder (around line 7377) to flatten `recipeData.instructions` using `splitSentences` from `recipe-spacing.ts`, renumber from 1, and render each sentence with `stepCircleSpan(n)`. Recipe card structured data (HowToStep) uses the same flattened list.
- Add a `flattenSteps` helper and a test to `recipe-spacing.ts`: 2 steps with 3 and 2 sentences turn into 5 steps numbered 1–5.
- Redeploy `generate-post`. Then use a one-off script to rewrite the Directions block of WordPress post "cinnabon-copycat-cinnamon-roll-recipe", which stays private.
