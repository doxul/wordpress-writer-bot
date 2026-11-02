// Resolves which DeepInfra model writes the hybrid recipe card for a job.
// Only allowlisted overrides are honoured; everything else uses the default.
export const DEEPINFRA_DEFAULT_MODEL = 'mistralai/Mistral-Small-24B-Instruct-2501';
export const DEEPINFRA_PROSE_MODEL = 'meta-llama/Meta-Llama-3.1-8B-Instruct';

// Upgrade saved DeepSeek selections for future submissions, not existing paid files.
export function resolveDeepinfraWriterModel(model: unknown): string {
  const value = typeof model === 'string' ? model.trim() : '';
  if (!/^[\w.-]+\/[\w.-]+$/.test(value) || /deepseek/i.test(value)) return DEEPINFRA_DEFAULT_MODEL;
  return value;
}

export function usesHybridRecipe(model: string): boolean {
  return model !== DEEPINFRA_DEFAULT_MODEL && !/deepseek/i.test(model);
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
