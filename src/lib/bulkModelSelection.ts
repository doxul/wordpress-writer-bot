export const DEEPINFRA_RECIPE_HYBRID_MODEL = 'meta-llama/Meta-Llama-3.1-8B-Instruct';
export const DEEPINFRA_DEFAULT_MODEL = 'mistralai/Mistral-Small-24B-Instruct-2501';

export function resolveBulkModel(provider: string, templateType: string | undefined, model: string): string {
  if (provider !== 'deepinfra') return model;
  return templateType === 'recipe' || templateType === 'listicle_top3' ? DEEPINFRA_RECIPE_HYBRID_MODEL : DEEPINFRA_DEFAULT_MODEL;
}