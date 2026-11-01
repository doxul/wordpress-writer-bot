// Resolves which DeepInfra model writes the hybrid recipe card for a job.
// Only allowlisted overrides are honoured; everything else uses the default.
export const RECIPE_CARD_MODEL_ALLOWLIST = new Set<string>([
  'mistralai/Mistral-Small-24B-Instruct-2501',
]);

export function resolveRecipeCardModel(override: unknown, defaultModel: string): string {
  const v = typeof override === 'string' ? override.trim() : '';
  return v && RECIPE_CARD_MODEL_ALLOWLIST.has(v) ? v : defaultModel;
}
