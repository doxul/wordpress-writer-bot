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

export function isRecoverableDeepinfraFailure(row: { status: string; error?: string | null }): boolean {
  return row.status === 'assembled' && row.error === 'DeepInfra returned unreadable JSON';
}