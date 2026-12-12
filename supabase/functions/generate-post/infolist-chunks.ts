// Live DeepInfra Info List: one 10-item JSON answer takes 70s+ on Llama 3.1 8B, past the
// bulk per-post limit. The items are named first, then written in small parallel groups
// with the unchanged article prompt; only its item-count and FAQ lines are narrowed.
export const INFOLIST_CHUNK = 3;

export function infolistChunkSizes(count: number, size = INFOLIST_CHUNK): number[] {
  const n = Math.max(0, Math.floor(count));
  if (!n) return [];
  const groups = Math.ceil(n / size);
  const base = Math.floor(n / groups), extra = n % groups;
  return Array.from({ length: groups }, (_, i) => base + (i < extra ? 1 : 0));
}

export function infolistNamesPrompt(topic: string, count: number): string {
  return `List the ${count} best, most relevant, real items for an article about "${topic}".
Return ONLY a valid JSON object: {"names": ["Item 1", "Item 2"]}
- Exactly ${count} different items, most important first
- Names only: no numbering, no descriptions, no markdown`;
}

export function parseInfolistNames(raw: string, count: number): string[] {
  let names: unknown = [];
  try {
    const text = String(raw || '').replace(/```json|```/gi, '');
    const parsed = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
    names = parsed?.names ?? parsed?.items;
  } catch { return []; }
  if (!Array.isArray(names)) return [];
  const seen = new Set<string>(); const out: string[] = [];
  for (const n of names) {
    const name = String(typeof n === 'string' ? n : (n as any)?.name || '').replace(/^\s*\d+[.)]\s*/, '').replace(/\*/g, '').trim();
    const key = name.toLowerCase();
    if (!name || name.length > 120 || seen.has(key)) continue;
    seen.add(key); out.push(name);
  }
  return out.slice(0, count);
}

export function splitInfolistNames(names: string[], size = INFOLIST_CHUNK): string[][] {
  const out: string[][] = []; let at = 0;
  for (const k of infolistChunkSizes(names.length, size)) { out.push(names.slice(at, at + k)); at += k; }
  return out;
}

// Narrow the full article prompt to one group. FAQs are written once, by the last group.
export function infolistChunkPrompt(mainPrompt: string, totalCount: number, names: string[], withFaqs: boolean): string {
  const itemsLine = `- Include exactly these ${names.length} items, in this order, with these exact names: ${names.join('; ')}`;
  let p = mainPrompt.replace(`- Include exactly ${totalCount} items in the list`, itemsLine);
  if (p === mainPrompt) p += `\n${itemsLine}`;
  if (!withFaqs) {
    const noFaq = '- Return "faqs": [] (the FAQs are written separately)';
    const q = p.replace('- FAQs should have 5-7 questions', noFaq);
    p = q === p ? `${p}\n${noFaq}` : q;
  }
  return p;
}

// Merge group answers back into the single object the template code already reads.
export function mergeInfolistChunks(chunks: any[]): { items: any[]; faqs: any[] } {
  const items: any[] = []; const faqs: any[] = []; const seen = new Set<string>();
  for (const c of chunks) {
    for (const it of Array.isArray(c?.items) ? c.items : []) {
      const key = String(it?.name || '').trim().toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key); items.push(it);
    }
    if (!faqs.length && Array.isArray(c?.faqs)) faqs.push(...c.faqs.filter((f: any) => f?.question && f?.answer));
  }
  return { items, faqs };
}
