# DeepInfra model choices on the Bulk page

## What changes for you
1. **3 Best Products listicle:** the model dropdown unlocks. You can pick Llama 3.1 8B, Llama + Qwen hybrid, or DeepSeek V4 Flash.
2. **Recipe:** the dropdown unlocks and shows every recipe option:
   - Hybrid: Llama 3.1 8B + Mistral Small 24B (current default)
   - Mistral Small 24B (all sections)
   - Llama 3.1 70B (all sections)
   - DeepSeek V4 Flash (all sections)
3. **Other templates (Article, Net Worth, Info List, Joke, Listicle):** the dropdown shows:
   - Mistral Small 24B (current default)
   - Llama 3.1 8B
   - Llama 3.1 70B
   - DeepSeek V4 Flash
   - Hybrid: Llama 3.1 8B + Mistral Small 24B
4. Defaults stay as they are, so jobs you start without changing the dropdown run like they do today. The model you pick is the one the job uses, and it shows on the job.

## What stays the same
- Templates, layouts and prompts are not changed.
- All of these still run on DeepInfra batch pricing. They never call your separate DeepSeek account.
- Short or broken answers are still fixed in a cheaper Mistral Small 24B repair batch.
- Jobs that are already running or submitted keep their current model, so you are not charged again for work already done.

## Technical details
- `src/lib/bulkModelSelection.ts`: add allowlists per template type (recipe, listicle_top3, standard). `resolveBulkModel` keeps the chosen model if it's on that template's list, otherwise it uses the template default. Update `bulkModelSelection.test.ts`: one test per allowlist and one for the default fallback.
- `BulkGenerator.tsx`: split `isDeepinfraRecipe` from listicle_top3, remove `disabled`, and use new option lists for recipe and standard templates.
- `bulk-generate/recipe-card-model.ts`: replace the "any DeepSeek → Mistral" rewrite in `resolveDeepinfraWriterModel` with an explicit allowlist (Mistral 24B, Llama 3.1 8B/70B, `deepseek-ai/DeepSeek-V4-Flash-0731`). Add a single-model mode so a chosen non-hybrid model writes both prose and the recipe card, and keep the repair model as Mistral 24B. The legacy-upgrade rule only applies to old DeepSeek IDs that aren't on the list. Update `recipe-card-model_test.ts`.
- Pass the hybrid option through as a separate value for standard templates and send it to `generate-post` as the prose/card split it already supports. If a standard template can't use the split, the hybrid option is left out of that template's list.
- Update the relevant AGENTS/project-knowledge rule about DeepInfra writer defaults. Deploy `bulk-generate`.
