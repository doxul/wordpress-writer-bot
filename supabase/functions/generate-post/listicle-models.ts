// DeepInfra model routing for the 3-best-products listicle (listicle_top3).
// Same split as the Recipe hybrid: Mistral Small 24B for structured/accuracy
// steps, Llama 3.1 8B for prose. Repairs always use Mistral Small 24B.
export const LISTICLE_MISTRAL = 'mistralai/Mistral-Small-24B-Instruct-2501';
export const LISTICLE_LLAMA = 'meta-llama/Meta-Llama-3.1-8B-Instruct';

const MISTRAL_STEPS = new Set(['amazon-query', 'top3-extras']);
const LLAMA_STEPS = new Set(['intro', 'product']);

/** Job ai_model value that makes Llama 3.1 8B write every listicle step (quality test mode). */
export const LISTICLE_LLAMA_ONLY = 'llama-only';

export function isListicleLlamaOnly(aiModel: string | null | undefined): boolean {
  return String(aiModel || '').trim().toLowerCase() === LISTICLE_LLAMA_ONLY;
}

/** Model for a step; llamaOnly forces Llama everywhere, including explicit overrides. */
export function resolveListicleModel(label: string, override?: string, llamaOnly = false): string {
  if (llamaOnly) return LISTICLE_LLAMA;
  return override || modelForListicleStep(label);
}

/** Repair model: Mistral normally; Llama itself in Llama-only mode. */
export function listicleRepairModel(llamaOnly = false): string {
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
