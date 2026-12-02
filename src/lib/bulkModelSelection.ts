export const DEEPINFRA_RECIPE_HYBRID_MODEL = 'meta-llama/Meta-Llama-3.1-8B-Instruct';
export const DEEPINFRA_DEFAULT_MODEL = 'mistralai/Mistral-Small-24B-Instruct-2501';

export const DEEPINFRA_LISTICLE_LLAMA_ONLY = 'llama-only';
export const DEEPINFRA_L27_TURBO = 'llama-turbo';
export const DEEPINFRA_L27_LITE = 'llama-lite';
export const DEEPINFRA_LISTICLE_LLAMA_QWEN = 'llama-qwen';
export const DEEPINFRA_LISTICLE_DEEPSEEK_ONLY = 'deepseek-only';

export const DEEPINFRA_LLAMA_70B = 'meta-llama/Meta-Llama-3.1-70B-Instruct';
export const DEEPINFRA_DEEPSEEK_V4 = 'deepseek-ai/DeepSeek-V4-Flash-0731';

export const DEEPINFRA_RECIPE_ALLOWED = [DEEPINFRA_RECIPE_HYBRID_MODEL, DEEPINFRA_DEFAULT_MODEL, DEEPINFRA_LLAMA_70B, DEEPINFRA_DEEPSEEK_V4];
export const DEEPINFRA_STANDARD_ALLOWED = [DEEPINFRA_DEFAULT_MODEL, DEEPINFRA_RECIPE_HYBRID_MODEL, DEEPINFRA_LLAMA_70B, DEEPINFRA_DEEPSEEK_V4];
export const DEEPINFRA_LISTICLE_ALLOWED = [DEEPINFRA_LISTICLE_LLAMA_ONLY, DEEPINFRA_LISTICLE_LLAMA_QWEN, DEEPINFRA_LISTICLE_DEEPSEEK_ONLY];
export const DEEPINFRA_L27_ALLOWED = [DEEPINFRA_L27_TURBO, DEEPINFRA_L27_LITE, ...DEEPINFRA_LISTICLE_ALLOWED];

export function resolveBulkModel(provider: string, templateType: string | undefined, model: string): string {
  if (provider !== 'deepinfra') return model;
  const allowed = templateType === 'listicle_2027' ? DEEPINFRA_L27_ALLOWED
    : templateType === 'listicle_top3' ? DEEPINFRA_LISTICLE_ALLOWED
    : templateType === 'recipe' ? DEEPINFRA_RECIPE_ALLOWED : DEEPINFRA_STANDARD_ALLOWED;
  return allowed.includes(model) ? model : allowed[0];
}
