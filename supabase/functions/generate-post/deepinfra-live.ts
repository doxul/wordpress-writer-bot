// Live DeepInfra writing for templates without a batch format (Info List, Article, Joke, Listicle).
// Only real DeepInfra model IDs are sent; helper overrides meant for other vendors
// (e.g. a Mistral model name) fall back to the job's model, then to Llama 3.1 8B.
export const DEEPINFRA_LIVE_DEFAULT = 'meta-llama/Meta-Llama-3.1-8B-Instruct';
export const DEEPINFRA_LIVE_ALLOWLIST = new Set<string>([
  DEEPINFRA_LIVE_DEFAULT,
  'mistralai/Mistral-Small-24B-Instruct-2501',
  'meta-llama/Meta-Llama-3.1-70B-Instruct',
  'deepseek-ai/DeepSeek-V4-Flash-0731',
]);

export function resolveDeepinfraLiveModel(override: unknown, jobModel: unknown): string {
  for (const m of [override, jobModel]) {
    const v = typeof m === 'string' ? m.trim() : '';
    if (DEEPINFRA_LIVE_ALLOWLIST.has(v)) return v;
  }
  return DEEPINFRA_LIVE_DEFAULT;
}

// 402 = account out of balance: surface it plainly, never retry or switch vendor.
export function deepinfraLiveError(status: number, body: string): { retry: boolean; message: string } {
  if (status === 402) return { retry: false, message: 'DeepInfra balance exhausted — top up the DeepInfra account to continue.' };
  if (status === 401 || status === 403) return { retry: false, message: 'Invalid DeepInfra API key.' };
  if (status === 429) return { retry: true, message: 'Rate limits exceeded, please try again later.' };
  if (status >= 500) return { retry: true, message: `DeepInfra generation failed ${status}: ${body.slice(0, 200)}` };
  return { retry: false, message: `DeepInfra generation failed ${status}: ${body.slice(0, 200)}` };
}
