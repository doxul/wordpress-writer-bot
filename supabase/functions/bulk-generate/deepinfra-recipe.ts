// Batch text is optional: unusable output must use the normal recipe generator.
export function parseCombinedJSON(raw: string): any | null {
  if (!raw) return null;
  let text = raw.replace(/```json|```/gi, '').trim();
  const first = text.indexOf('{'), last = text.lastIndexOf('}');
  if (first === -1 || last <= first) return null;
  text = text.slice(first, last + 1);
  for (const candidate of [text, text.replace(/,\s*([}\]])/g, '$1')]) {
    try { return JSON.parse(candidate); } catch { /* try recovery */ }
  }
  return null;
}

export function deepinfraRecipeBody(hit?: { text?: string; error?: string }): Record<string, unknown> {
  const pre = parseCombinedJSON(hit?.text || '');
  const body: Record<string, unknown> = { aiProvider: 'deepseek', aiModel: 'deepseek-v4-flash' };
  // Preserve the existing acceptance rule for valid batch output. Never send an
  // empty precomputed object: that would bypass the four normal writing calls.
  if (!hit?.error && pre && (pre.recipe || pre.blogIntro)) body.precomputed = pre;
  return body;
}

type Hit = { text?: string; error?: string; promptTokens?: number; completionTokens?: number };
// Hybrid run: prose from the writer model + recipe card from DeepSeek. If either
// half is unusable, return an empty hit so the whole post uses normal DeepSeek.
export function mergeHybridHits(prose?: Hit, recipe?: Hit): Hit {
  const tokens = {
    promptTokens: (Number(prose?.promptTokens) || 0) + (Number(recipe?.promptTokens) || 0),
    completionTokens: (Number(prose?.completionTokens) || 0) + (Number(recipe?.completionTokens) || 0),
  };
  const p = prose?.error ? null : parseCombinedJSON(prose?.text || '');
  const r = recipe?.error ? null : parseCombinedJSON(recipe?.text || '');
  const card = r?.recipe && typeof r.recipe === 'object' ? r.recipe : null;
  if (!p?.blogIntro || !card) return { text: '', ...tokens };
  return { text: JSON.stringify({ blogIntro: p.blogIntro, recipe: card, faq: p.faq || '', conclusion: p.conclusion || '' }), ...tokens };
}
