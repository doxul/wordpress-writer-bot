// Resolves which DeepInfra model writes the hybrid recipe card for a job.
// Only allowlisted overrides are honoured; everything else uses the default.
export const DEEPINFRA_DEFAULT_MODEL = 'mistralai/Mistral-Small-24B-Instruct-2501';
export const DEEPINFRA_PROSE_MODEL = 'meta-llama/Meta-Llama-3.1-8B-Instruct';

// Upgrade saved DeepSeek selections for future submissions, not existing paid files.
// Only these DeepInfra writers are accepted; anything else (incl. legacy DeepSeek IDs) uses the default.
export const DEEPINFRA_WRITER_ALLOWLIST = new Set<string>([
  DEEPINFRA_DEFAULT_MODEL,
  DEEPINFRA_PROSE_MODEL,
  'meta-llama/Meta-Llama-3.1-70B-Instruct',
  'deepseek-ai/DeepSeek-V4-Flash-0731',
]);

export function resolveDeepinfraWriterModel(model: unknown): string {
  const value = typeof model === 'string' ? model.trim() : '';
  return DEEPINFRA_WRITER_ALLOWLIST.has(value) ? value : DEEPINFRA_DEFAULT_MODEL;
}

// Only Recipe + Llama 3.1 8B splits prose and card; every other choice writes everything itself.
export function usesHybridRecipe(model: string, templateType = 'recipe'): boolean {
  return templateType === 'recipe' && model === DEEPINFRA_PROSE_MODEL;
}

export function resolveDeepinfraRepairModel(): string {
  return DEEPINFRA_DEFAULT_MODEL;
}
export const RECIPE_CARD_MODEL_ALLOWLIST = new Set<string>([
  'mistralai/Mistral-Small-24B-Instruct-2501',
]);

export function resolveRecipeCardModel(override: unknown, defaultModel = DEEPINFRA_DEFAULT_MODEL): string {
  const v = typeof override === 'string' ? override.trim() : '';
  return v && RECIPE_CARD_MODEL_ALLOWLIST.has(v) ? v : defaultModel;
}
