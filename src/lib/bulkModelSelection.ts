export const DEEPINFRA_RECIPE_HYBRID_MODEL = 'meta-llama/Meta-Llama-3.1-8B-Instruct';
export const DEEPINFRA_DEFAULT_MODEL = 'mistralai/Mistral-Small-24B-Instruct-2501';

export const DEEPINFRA_LISTICLE_LLAMA_ONLY = 'llama-only';

export function resolveBulkModel(provider: string, templateType: string | undefined, model: string): string {
  if (provider !== 'deepinfra') return model;
  if (templateType === 'listicle_top3') return DEEPINFRA_LISTICLE_LLAMA_ONLY;
  return templateType === 'recipe' ? DEEPINFRA_RECIPE_HYBRID_MODEL : DEEPINFRA_DEFAULT_MODEL;
}