export const DEEPINFRA_RECIPE_HYBRID_MODEL = 'meta-llama/Meta-Llama-3.1-8B-Instruct';
export const DEEPINFRA_DEFAULT_MODEL = 'mistralai/Mistral-Small-24B-Instruct-2501';

export const DEEPINFRA_LISTICLE_LLAMA_ONLY = 'llama-only';
export const DEEPINFRA_LISTICLE_LLAMA_QWEN = 'llama-qwen';
export const DEEPINFRA_LISTICLE_DEEPSEEK_ONLY = 'deepseek-only';

export function resolveBulkModel(provider: string, templateType: string | undefined, model: string): string {
  if (provider !== 'deepinfra') return model;
  if (templateType === 'listicle_top3') return model === DEEPINFRA_LISTICLE_LLAMA_QWEN || model === DEEPINFRA_LISTICLE_DEEPSEEK_ONLY ? model : DEEPINFRA_LISTICLE_LLAMA_ONLY;
  return templateType === 'recipe' ? DEEPINFRA_RECIPE_HYBRID_MODEL : DEEPINFRA_DEFAULT_MODEL;
}