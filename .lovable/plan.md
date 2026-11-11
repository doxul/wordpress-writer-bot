# Rewrite the same 5 Browens Gifts posts with DeepSeek (DeepInfra)

## Goal
Rewrite the 5 posts from the Llama + Qwen test with DeepSeek-V4-Flash-0731 on DeepInfra for every step, then compare quality and cost.

Posts:
- gift-ideas-for-38-year-old-woman
- gift-ideas-for-65-year-old-woman
- gift-ideas-for-25-year-old-woman-birthday
- gift-ideas-for-80-year-old-woman
- gift-ideas-for-19-year-old-boy

## What changes
- Add a new writer choice, "DeepSeek V4 Flash (all steps)", for the 3-best-products listicle. It sits next to the Llama-only, Mistral-only and Llama + Qwen choices on the Bulk page.
- DeepSeek writes everything: the Amazon search phrase, intro, descriptions, product names, pros and cons, and repairs.
- All existing safeguards stay: the exact-title Amazon search, top 3 kept in Amazon's order, the gender filter, product-name checks, fact sheets and stray-title cleanup. Layout, colours and fonts stay the same.
- The posts are rewritten in place, like before. Each original is backed up first, and URLs, slugs and featured images are kept.

## Report afterwards
- Quality for each post: product names, descriptions, pros and cons, and any stray lines, compared with the earlier Llama + Qwen versions.
- Pricing: estimated cost per post from the recorded input/output word counts at DeepInfra's live rates ($0.06 in / $0.18 out per 1M tokens), plus estimates for 1k and 10k posts, side by side with Llama-only and Llama + Qwen.
- How long each post took and any timeouts.

## Technical details
- `listicle-models.ts`: add `LISTICLE_DEEPSEEK = 'deepseek-ai/DeepSeek-V4-Flash-0731'`, mode `deepseek-only`, and `isListicleDeepSeekOnly`. Extend `resolveListicleModel` and `listicleRepairModel`. Treat DeepSeek output like Mistral in `needsListicleRepair` (no Llama-style repair), and set max_tokens caps for the DeepSeek steps.
- `generate-post/index.ts`: pass the flag to the resolver calls.
- `bulkModelSelection.ts` and `BulkGenerator.tsx`: add the option. `rewrite-in-place`: accept it.
- Add tests in `listicle-models_test.ts` and `bulkModelSelection.test.ts`. Update the AGENTS.md rule.
- Deploy `generate-post` and `rewrite-in-place`, then start one rewrite job for the 5 posts with `aiModel: 'deepseek-only'`.
