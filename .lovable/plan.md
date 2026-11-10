# Llama + Qwen hybrid for the 3-best-products listicle

## What changes
A new writer option, **"Llama + Qwen hybrid"**, appears on the Bulk page (and for rewrites) next to "Llama 3.1 8B (all steps)" when the 3-best-products listicle runs on DeepInfra. Existing options stay as they are.

| Step | Writer |
|---|---|
| Intro paragraphs | Llama 3.1 8B |
| Product descriptions | Llama 3.1 8B |
| Amazon search phrase / product picking | Qwen 2.5 7B |
| Pros and cons (batches + one-at-a-time fill-in) | Qwen 2.5 7B |
| Product names (tidy step, from Amazon wording) | Qwen 2.5 7B |
| Repairs of short/looping Llama text | Qwen 2.5 7B |

Note: DeepInfra's Qwen 2.5 is the 7B model (there is no "2.5B"); that is what will be used.

All existing safeguards stay: exact-title Amazon search, Amazon order for top 3, gender filter, name checks, fact sheets, stray-title cleanup. Layout, colours and fonts unchanged.

## Test
After deploying, rewrite 5 Browens Gifts posts in place (the next 5 from the published-posts list after the 20 already done), keeping their links, titles and featured photos, and report per-model token use and exact cost, plus estimates for 1k and 10k posts (expected around $0.70 per 1,000).

## Technical details
- `listicle-models.ts`: add `LISTICLE_QWEN = 'Qwen/Qwen2.5-7B-Instruct'`, mode `llama-qwen`, `isListicleLlamaQwen`; extend `resolveListicleModel` / `listicleRepairModel` so in this mode labels `intro`, `product` -> Llama and `amazon-query`, `top3-extras`, pros/cons, `tidy-titles` and repairs -> Qwen. `needsListicleRepair` unchanged (still targets Llama output).
- `generate-post/index.ts`: thread the new flag where llamaOnly/mistralOnly are passed; ensure pros/cons and tidy-title calls use labeled steps routed through the resolver.
- `src/lib/bulkModelSelection.ts` + Bulk page: add the option; `rewrite-in-place` accepts it.
- Tests in `listicle-models_test.ts` for each step's model in the new mode; record the rule in AGENTS.md.
