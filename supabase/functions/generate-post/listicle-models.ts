// DeepInfra model routing for the 3-best-products listicle (listicle_top3).
// Same split as the Recipe hybrid: Mistral Small 24B for structured/accuracy
// steps, Llama 3.1 8B for prose. Repairs always use Mistral Small 24B.
export const LISTICLE_MISTRAL = 'mistralai/Mistral-Small-24B-Instruct-2501';
export const LISTICLE_LLAMA = 'meta-llama/Meta-Llama-3.1-8B-Instruct';

export const LISTICLE_QWEN = 'Qwen/Qwen2.5-7B-Instruct';

/** Job ai_model value: Llama writes intro/descriptions; Qwen does Amazon parsing, pros/cons, product names and repairs. */
export const LISTICLE_LLAMA_QWEN = 'llama-qwen';
export function isListicleLlamaQwen(aiModel: string | null | undefined): boolean {
  return String(aiModel || '').trim().toLowerCase() === LISTICLE_LLAMA_QWEN;
}
// Product names stay on Llama: Qwen ignores "name only" and rambles past any sane length cap.
const QWEN_STEPS = new Set(['amazon-query', 'top3-extras']);
/** Llama+Qwen hybrid: structured steps go to Qwen, every prose step to Llama. */
export function modelForLlamaQwenStep(label: string): string {
  return QWEN_STEPS.has(label) ? LISTICLE_QWEN : LISTICLE_LLAMA;
}

const MISTRAL_STEPS = new Set(['amazon-query', 'top3-extras']);
const LLAMA_STEPS = new Set(['intro', 'product']);

/** Job ai_model value that makes Llama 3.1 8B write every listicle step (quality test mode). */
export const LISTICLE_LLAMA_ONLY = 'llama-only';

export function isListicleLlamaOnly(aiModel: string | null | undefined): boolean {
  return String(aiModel || '').trim().toLowerCase() === LISTICLE_LLAMA_ONLY;
}

/** Job ai_model value that makes Mistral Small 24B write every listicle step. */
export const LISTICLE_MISTRAL_ONLY = 'mistral-only';
export function isListicleMistralOnly(aiModel: string | null | undefined): boolean {
  return String(aiModel || '').trim().toLowerCase() === LISTICLE_MISTRAL_ONLY;
}

/** Job ai_model value that makes DeepSeek V4 Flash 0731 write every listicle step. */
export const LISTICLE_DEEPSEEK = 'deepseek-ai/DeepSeek-V4-Flash-0731';
export const LISTICLE_DEEPSEEK_ONLY = 'deepseek-only';
export function isListicleDeepSeekOnly(aiModel: string | null | undefined): boolean {
  return String(aiModel || '').trim().toLowerCase() === LISTICLE_DEEPSEEK_ONLY;
}

/** Model for a step; llamaOnly / mistralOnly force one model everywhere, including explicit overrides. */
export function resolveListicleModel(label: string, override?: string, llamaOnly = false, mistralOnly = false, llamaQwen = false, deepseekOnly = false): string {
  if (deepseekOnly) return LISTICLE_DEEPSEEK;
  if (llamaQwen) return modelForLlamaQwenStep(label);
  if (mistralOnly) return LISTICLE_MISTRAL;
  if (llamaOnly) return LISTICLE_LLAMA;
  return override || modelForListicleStep(label);
}

/** Repair model: Mistral normally; Llama itself in Llama-only mode. */
export function listicleRepairModel(llamaOnly = false, llamaQwen = false, deepseekOnly = false): string {
  if (deepseekOnly) return LISTICLE_DEEPSEEK;
  if (llamaQwen) return LISTICLE_QWEN;
  return llamaOnly ? LISTICLE_LLAMA : LISTICLE_MISTRAL;
}

export function modelForListicleStep(label: string): string {
  if (LLAMA_STEPS.has(label)) return LISTICLE_LLAMA;
  if (MISTRAL_STEPS.has(label)) return LISTICLE_MISTRAL;
  return LISTICLE_MISTRAL;
}

/** Llama output that is empty, too short, or looping gets one Mistral repair. */
export function needsListicleRepair(model: string, text: string, minLen = 40): boolean {
  if (model !== LISTICLE_LLAMA) return false;
  const t = (text || '').trim();
  if (t.length < minLen) return true;
  const sentences = t.split(/(?<=[.!?])\s+/).map((s) => s.trim().toLowerCase()).filter((s) => s.length > 20);
  return sentences.length >= 4 && new Set(sentences).size <= sentences.length / 2;
}
