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

// ---- Repair routing (DeepInfra runs never call direct DeepSeek) ----
// Mirrors generate-post's own acceptance thresholds: FAQ > 80 chars, conclusion >= 60 words.
export type RepairKind = 'full' | 'prose';
const words = (s: unknown) => String(s || '').replace(/<[^>]*>/g, ' ').trim().split(/\s+/).filter(Boolean).length;

export function repairKindFor(body: Record<string, unknown>): RepairKind | null {
  const pre = body.precomputed as any;
  if (!pre) return 'full';
  if (String(pre.faq || '').trim().length <= 80 || words(pre.conclusion) < 60) return 'prose';
  return null;
}

// Fold a repair-batch hit into the original output. 'full' replaces it; 'prose'
// only fills the FAQ/conclusion that were missing or short.
export function applyRepair(base: Hit, repair: Hit | undefined, kind: RepairKind): Hit {
  if (!repair) return base;
  const tokens = {
    promptTokens: (Number(base?.promptTokens) || 0) + (Number(repair?.promptTokens) || 0),
    completionTokens: (Number(base?.completionTokens) || 0) + (Number(repair?.completionTokens) || 0),
  };
  if (kind === 'full') return { text: repair.error ? '' : (repair.text || ''), ...tokens };
  const b = parseCombinedJSON(base?.text || '') || {};
  const r = repair.error ? {} : (parseCombinedJSON(repair.text || '') || {});
  const faq = String(b.faq || '').trim().length > 80 ? b.faq : (r.faq || b.faq || '');
  const conclusion = words(b.conclusion) >= 60 ? b.conclusion : (r.conclusion || b.conclusion || '');
  return { text: JSON.stringify({ ...b, faq, conclusion }), ...tokens };
}
