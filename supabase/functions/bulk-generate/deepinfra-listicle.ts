// Listicle 2027 DeepInfra batch helpers: prompts come fully parameterised from generate-post's prepare step.
export const isL27BatchJob = (provider: unknown, templateType: unknown, model: unknown) =>
  provider === 'deepinfra' && templateType === 'listicle_2027' && (!model || model === 'llama-only' || model === 'llama-turbo' || model === 'llama-lite');

export function l27Line(rowId: string, pr: any): string {
  const messages = pr.systemPrompt ? [{ role: 'system', content: pr.systemPrompt }, { role: 'user', content: pr.prompt }] : [{ role: 'user', content: pr.prompt }];
  return JSON.stringify({
    custom_id: `${rowId}::${pr.label}`, method: 'POST', url: '/v1/chat/completions',
    body: {
      model: pr.model, messages, temperature: pr.temperature ?? 0.7, max_tokens: pr.max_tokens ?? 1600,
      ...(pr.presence_penalty != null ? { presence_penalty: pr.presence_penalty } : {}),
      ...(pr.frequency_penalty != null ? { frequency_penalty: pr.frequency_penalty } : {}),
    },
  });
}

type Hit = { text?: string; promptTokens?: number; completionTokens?: number };
export function l27Texts(results: Record<string, Hit> | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(results || {})) if (k !== 'repair' && v && typeof v.text === 'string' && v.text.trim()) out[k] = v.text;
  return out;
}
export function l27Usage(results: Record<string, Hit> | null | undefined) {
  let prompt = 0, completion = 0, calls = 0;
  for (const [k, v] of Object.entries(results || {})) {
    if (k === 'repair' || !v) continue;
    prompt += Number(v.promptTokens) || 0; completion += Number(v.completionTokens) || 0; calls++;
  }
  return { prompt, completion, calls };
}
// Merge repair-batch hits under their own labels; missing labels stay missing so the item is dropped, never re-billed live.
export function l27MergeRepairs(results: Record<string, Hit> | null | undefined, parsed: Record<string, Hit>, rowId: string, labels: string[]) {
  const merged: Record<string, Hit> = { ...(results || {}) };
  let missing = 0;
  for (const l of labels) { const h = parsed[`${rowId}::${l}`]; if (h?.text) merged[l] = h; else missing++; }
  merged.repair = { text: 'l27' } as Hit;
  return { merged, missing };
}
// DeepInfra rejects a whole batch on one duplicate custom_id; keep the first line per id.
export function uniqueLines(lines: string[]): string[] {
  const seen = new Set<string>();
  return lines.filter((l) => { const id = String(JSON.parse(l)?.custom_id || ''); if (seen.has(id)) return false; seen.add(id); return true; });
}
