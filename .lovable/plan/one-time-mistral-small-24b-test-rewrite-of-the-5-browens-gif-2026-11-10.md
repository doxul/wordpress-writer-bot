# One-time Mistral Small 24B test rewrite of the 5 Browens Gifts posts

## Goal
Rewrite the same 5 test posts once with Mistral Small 24B writing every step: intro, product names, descriptions, pros/cons and repairs. You can then compare the writing quality against the Llama versions before the full run.

## What happens
1. Add a "Mistral Small 24B (all steps)" writer option for the 3-best-products listicle, alongside the existing Llama-only option. Llama-only stays as it is.
2. Set the rewrite job to use Mistral for this test and redo the same 5 posts, written in place as before. Title, web address, featured image and internal links are kept.
3. Use your saved product prompt, the 2-products-per-call description groups and the refusal/copy checks unchanged.
4. Check all 50 products: each description names its item, doesn't drift to other gifts, has no refusal or copied text, and has Pros and Cons. Report the exact cost. Mistral should cost about $0.0013 per post, versus about $0.0005 with Llama.
5. Afterwards the job stays paused. You choose Mistral or Llama for the remaining 565 posts.

## Technical details
- `listicle-models.ts`: add `LISTICLE_MISTRAL_ONLY = 'mistral-only'`, `isListicleMistralOnly()`, and make `resolveListicleModel`/`listicleRepairModel` return Mistral for every step in that mode. Add tests mirroring the llama-only ones.
- `generate-post/index.ts`: pass the mistral-only flag wherever llama-only is resolved today.
- Set `rewrite_jobs.ai_model = 'mistral-only'` for job `8ffe26c7`, reset the 5 done items to pending, then start with stop_after=5.
- The off-topic description check from the previous plan is not part of this step. We'll decide on it after you've seen Mistral's output.
