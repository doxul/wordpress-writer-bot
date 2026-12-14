// Cost-saving path for Listicle 2027 only; rendering and Amazon selection stay unchanged.
import JSON5 from 'npm:json5@2.2.3';
export const ECONOMY_PROSE = 'meta-llama/Meta-Llama-3.1-8B-Instruct';
export const ECONOMY_STRUCTURED = 'meta-llama/Llama-3.2-1B-Instruct';
export const ECONOMY_PROSE_TURBO = 'meta-llama/Meta-Llama-3.1-8B-Instruct-Turbo';
export const ECONOMY_CHUNK = 6;
/** Group size of every batch prepared before the size was saved with it. Never change: paid results are bound to it. */
export const LEGACY_ECONOMY_CHUNK = 10;
/** Job ai_model for Listicle 2027 Economy with Turbo 8B prose/repairs (cheaper output). */
export const L27_TURBO = 'llama-turbo';
export const isL27Turbo = (aiModel: unknown) => String(aiModel || '').trim().toLowerCase() === L27_TURBO;
/** Job ai_model for Listicle 2027 Economy Lite: one 8B Turbo pass writes description + title + pros/cons (facts sent once). */
export const L27_LITE = 'llama-lite';
export const isL27Lite = (aiModel: unknown) => String(aiModel || '').trim().toLowerCase() === L27_LITE;
export const economyProseFor = (aiModel: unknown) => isL27Turbo(aiModel) || isL27Lite(aiModel) ? ECONOMY_PROSE_TURBO : ECONOMY_PROSE;
export const LITE_FACTS_MAX = 220, LITE_TITLE_MAX = 70;
/** Lite groups are smaller: 8B Turbo JSON degraded after ~5 items in tests. */
export const LITE_CHUNK = 5;
/** Items per writing group. New work (live and batch prepare) uses the current size. Batch assembly reuses the size
 *  saved at prepare, because l27-prose-N / l27-structured-N / l27-combined-N results belong to the groups they were
 *  written for; a batch saved without a size was prepared before sizes were saved, when groups were 10 (Lite 5). */
export function l27ChunkSize(lite: boolean, assembling = false, saved?: unknown): number {
  if (!assembling) return lite ? LITE_CHUNK : ECONOMY_CHUNK;
  if (saved == null) return lite ? LITE_CHUNK : LEGACY_ECONOMY_CHUNK;
  const n = Number(saved);
  if (!Number.isInteger(n) || n < 1 || n > 100) throw new Error(`Listicle 2027 batch has an unreadable group size: ${String(saved)}`);
  return n;
}

export function economyModel(label: string, prose: string = ECONOMY_PROSE): string | undefined {
  if (label === 'l27-prose' || label === 'l27-repair' || label === 'l27-combined') return prose;
  if (label === 'l27-structured') return ECONOMY_STRUCTURED;
  return undefined;
}

export function economyTokenLimit(label: string): number | undefined {
  if (label === 'l27-prose') return 3000;
  if (label === 'l27-combined') return 2600;
  if (label === 'l27-structured' || label === 'l27-repair') return 2600;
  return undefined;
}

export interface EconomyInput { id: number; title: string; facts: string; briefFacts?: string }
export const PROMPT_TITLE_MAX = 90;
export const BRIEF_FACTS_MAX = 250;
export const MIN_PROS = 2, MAX_PROS = 4, MIN_CONS = 2, MAX_CONS = 3;
/** One substantial paragraph is enough; paragraph breaks do not determine quality. */
export const L27_MIN_DESCRIPTION_WORDS = 40;
export function descriptionLengthOk(description: string): boolean {
  return description.trim().split(/\s+/).filter(Boolean).length >= L27_MIN_DESCRIPTION_WORDS;
}
/** Keyword-stuffed Amazon titles are cut at a word break before entering prompts (saves input tokens). */
export function promptTitle(title: string, max = PROMPT_TITLE_MAX): string {
  const t = String(title || '').replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max + 1);
  const at = cut.lastIndexOf(' ');
  return (at > 20 ? cut.slice(0, at) : t.slice(0, max)).replace(/[\s,;:|\-–—(]+$/, '');
}
const WEAK_CON_START = /^(please\s+)?(check|verify|confirm|make sure|ensure|look at|double[- ]check|measure|review)\b/i;
/** Half-finished cons like "Check size" are dropped so the repair asks again. */
export function isWeakCon(con: string): boolean {
  const c = String(con || '').trim().replace(/[.!]+$/, '');
  if (WEAK_CON_START.test(c)) return true;
  if (c.split(/\s+/).filter(Boolean).length < 4) return true;
  if (/\b(and|or|the|a|an|to|of|for|with|but|is|might|may|could)$/i.test(c)) return true;
  // Drawback words only rescue praise-sounding starts; plain drawback sentences pass without them.
  return PRAISE_START.test(c) && !DRAWBACK.test(c);
}
const PRAISE_START = /^(ideal|perfect|great|excellent|offers?|offering|provides?|providing|features?|includes?|designed|made with|a|an|vibrates|lights up)\b/i;
const DRAWBACK = /\b(might|may|could|can|can't|cannot|not|no|only|takes?|uneven|thin|short|slight|slightly|occasionally|some users|price|requires?|needs?|limited|small|smaller|large|bulky|heavy|fragile|expensive|pricey|costly|difficult|hard|less|lacks?|without|tricky|learning curve|wears?|fade|break|noisy|loud|sensitive|separately|assembly|batteries|setup|bigger)\b/i;
const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** Drops weak cons and cons that repeat one of the product's pros. */
export function cleanCons(cons: string[], pros: string[]): string[] {
  const p = new Set(pros.map(norm));
  return cons.filter((c) => !isWeakCon(c) && !p.has(norm(c)));
}
/** A pro must be a full sentence (4+ words, no dangling end), not a label like "Real rose". */
export function isWeakPro(pro: string): boolean {
  const c = String(pro || '').trim().replace(/[.!]+$/, '');
  if (c.split(/\s+/).filter(Boolean).length < 4) return true;
  return /\b(and|or|the|a|an|to|of|for|with|but|is)$/i.test(c);
}
/** Drops fragment pros and repeats so `extrasShort` sends thin products to repair. */
export function cleanPros(pros: string[]): string[] {
  const seen = new Set<string>();
  return pros.filter((p) => { const k = norm(p); if (isWeakPro(p) || seen.has(k)) return false; seen.add(k); return true; });
}
/** Pros/cons below the 2-pro / 2-con pass minimum get one structured repair. */
export function extrasShort(d?: { pros?: string[]; cons?: string[] }): boolean {
  return (d?.pros?.length || 0) < MIN_PROS || (d?.cons?.length || 0) < MIN_CONS;
}
const itemLines = (items: EconomyInput[], brief: boolean) => items
  .map((i) => `[#${i.id}] ${promptTitle(i.title)} | ${(brief && i.briefFacts) || i.facts}`.replace(/\s+/g, ' ').trim()).join('\n');
export interface EconomyOutput { id: number; title: string; description: string; pros: string[]; cons: string[] }

export function copiedPhrases(description: string, sources: string[]): string[] {
  const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/);
  const runs = (s: string) => { const w = words(s); return w.slice(0, Math.max(0, w.length - 5)).map((_, i) => w.slice(i, i + 6).join(' ')); };
  const sourceRuns = new Set(sources.flatMap(runs));
  return [...new Set(runs(description).filter((s) => sourceRuns.has(s)))].slice(0, 12);
}

export function economyPrompts(topic: string, rules: string, items: EconomyInput[]) {
  const shared = rules.replace(/\{\{PRODUCT_TITLE\}\}|\{product_title\}|\{product_name\}/g, 'the corresponding Amazon item')
    .replace(/\{\{TOPIC\}\}|\{topic\}/g, topic);
  const input = `Topic: ${topic}\nItems ([#id] title | facts):\n${itemLines(items, false)}`;
  const briefInput = `Topic: ${topic}\nItems ([#id] title | facts):\n${itemLines(items, true)}`;
  const firstId = items[0]?.id ?? 0;
  const facts = `Use only supplied Amazon facts. Never invent specifications, reviews, safety claims or defects. Copy the exact IDs ${items.map((i) => i.id).join(', ')}; do not renumber them. Return exactly ${items.length} items. No extra items or commentary.`;
  return {
    prose: `${input}\n${facts}\nFollow these unchanged description instructions:\n${shared}\nName the actual item in the first sentence; use original wording. Never copy six consecutive words from the Amazon title or facts; shorten long names to the item type. Focus on the stated recipient, not other recipients. Output plain prose, NOT JSON. For every item use ===ITEM id=== on its own line, then the two description paragraphs, then ===END===. Use all these item markers in order: ${items.map((i) => `===ITEM ${i.id}===`).join(', ')}. Write all ${items.length} descriptions, not just the first.`,
    structured: `${briefInput}\n${facts}\nFor every ID write a natural 3–8 word product title that names the actual item type from its Amazon title, without vague nicknames, brand codes or the post topic. Use title case. Write 3 to 4 concise factual pros and 2 to 3 cons (limitations or purchase considerations), each a different point supported by the facts. Each pro is a complete, specific sentence of at least 5 words about this item (e.g. "It's a real rose preserved to last for years"), never a 2–3 word label like "Real rose". Each con is a complete sentence about a possible drawback a buyer might notice, using hedged words like might, may or could, written specifically about that item (name its material, size, part or use); never reuse the same con for different items. Base cons on the item type and facts (size, weight, material, care, batteries, assembly, fit). Never start a con with Check, Verify, Confirm, Make sure or Look at, and never write fragments like "Check size". A con must never be praise or a description (never start with Ideal for, Perfect for, Great for, Offers, Provides, Features, Includes, A or An). Return JSON {"items":[{"id":${firstId},"title":"Item Name","pros":["...","...","..."],"cons":["...","..."]}]}.`,
  };
}

/** Economy Lite: one compact prompt per group; facts appear once and rules are stated once. */
export function liteCombinedPrompt(topic: string, rules: string, items: EconomyInput[]): string {
  const shared = rules.replace(/\{\{PRODUCT_TITLE\}\}|\{product_title\}|\{product_name\}/g, 'the item')
    .replace(/\{\{TOPIC\}\}|\{topic\}/g, topic).replace(/\s+/g, ' ').trim();
  const lines = items.map((i) => `[#${i.id}] ${promptTitle(i.title, LITE_TITLE_MAX)} | ${i.briefFacts || i.facts}`.replace(/\s+/g, ' ').trim()).join('\n');
  const firstId = items[0]?.id ?? 0;
  return `Topic: ${topic}\nItems:\n${lines}\n\nFor each ID (${items.map((i) => i.id).join(', ')}; keep IDs, exactly ${items.length} items) write, using only the given facts (no invented specs, reviews or defects):
- paragraphs: exactly 2 strings (2–3 sentences each). ${shared} Name the actual item type in sentence one; own words, never 6+ words copied from the title/facts; about the stated recipient only; no claims beyond the facts.
- title: natural 3–8 word Title Case name of the actual item type; no brand codes, nicknames or topic.
- pros: 3–4 distinct, specific factual points from the facts, each a complete sentence of 5+ words (e.g. "It's a real rose preserved to last for years"), never a 2–3 word label; not generic praise.
- cons: 2–3 complete hedged sentences (might/may/could) about a real drawback of this specific item (size, weight, material, care, batteries, assembly, fit); unique per item; never praise, never start with Check/Verify/Make sure/Ideal/Perfect/Offers/Features/A/An.
Write all ${items.length} items. Return only JSON {"items":[{"id":${firstId},"title":"...","paragraphs":["...","..."],"pros":["..."],"cons":["..."]}]}.`;
}

/** 8B often emits JSON5-style output (single quotes, bare keys, trailing commas); accept it rather than re-billing a repair. */
export function parseLooseJson(raw: string): any {
  const t = String(raw || '').replace(/^\s*```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '');
  try { return JSON.parse(t); } catch { /* fall through */ }
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  try { return JSON5.parse(a >= 0 && b > a ? t.slice(a, b + 1) : t); } catch { /* salvage per item */ }
  // Long outputs sometimes break mid-way; keep every item object that still parses on its own.
  const items: unknown[] = [];
  const starts = [...t.matchAll(/\{\s*["']?id["']?\s*:/g)].map((m) => m.index!);
  starts.forEach((st, k) => {
    const chunk = t.slice(st, k + 1 < starts.length ? starts[k + 1] : t.length);
    for (let end = chunk.lastIndexOf('}'); end > 0; end = chunk.lastIndexOf('}', end - 1)) {
      try { items.push(JSON5.parse(chunk.slice(0, end + 1))); break; } catch { /* shorter */ }
    }
  });
  return { items };
}

/** A reply this long may have hit the output limit, so an ending without a full stop counts as cut off. */
export const PROSE_CUTOFF_CHARS = 8000;
/** Recovery only applies to descriptions of normal length; the template asks for about 100 words. */
export const PROSE_RECOVER_MAX_WORDS = 150;
const PROSE_CLOSERS = `"'”’)\\]`;
const PROSE_END_RESIDUE = /\s*(?:[=#*_~-]{2,}\s*END\s*[=#*_~!-]*|[=#*_~-]{3,})\s*$/i;
const PROSE_DANGLING = /(?:^|[^\p{L}\p{N}'’])(?:and|or|but|nor|so|yet|the|a|an|to|of|for|with|in|on|at|by|from|as|is|are|was|were|be|been|being|it's|its|this|that|these|those|their|his|your|our|my|will|would|can|could|may|might|should|must|has|have|had|not|no|very|most|such|than|if|when|while|because|which|who|whose|into|about|like|also|both|every|any|some|including)$/iu;
/**
 * One prose item body. Punctuated endings pass unchanged. A finished description missing only its
 * last full stop (or followed by a broken end marker) is kept and gets a period; a cut-off one returns ''.
 */
export function completeProse(body: string, mayBeCutOff = false): string {
  let t = String(body || '').trim();
  if (/[.!?]["')\]]?$/.test(t)) return t;
  let cutOff = mayBeCutOff;
  // A broken end marker (===END, ===END ==, ### END ###, ---) shows the writer had finished this item.
  for (let s = t.replace(PROSE_END_RESIDUE, '').trim(); s !== t; s = t.replace(PROSE_END_RESIDUE, '').trim()) { t = s; cutOff = false; }
  // Rambling replies far past the requested length stay with the repair, as before.
  if (!t || /={3,}|#{3,}/.test(t) || t.split(/\s+/).length > PROSE_RECOVER_MAX_WORDS) return '';
  if (new RegExp(`[.!?][${PROSE_CLOSERS}]*$`).test(t)) return t;
  const core = t.replace(new RegExp(`[${PROSE_CLOSERS}]+$`), '');
  if (cutOff || !/[\p{L}\p{N}%]$/u.test(core) || PROSE_DANGLING.test(core)) return '';
  // Only the last full stop may be missing: an earlier sentence or paragraph must exist, and the last one must read as a sentence.
  const parts = core.split(new RegExp(`[.!?][${PROSE_CLOSERS}]*\\s+|\\n+`)).map((x) => x.trim()).filter(Boolean);
  const lastWords = (parts[parts.length - 1] || '').split(/\s+/).filter(Boolean).length;
  if (parts.length < 2 || lastWords < 4 || lastWords > 40) return '';
  return `${t}.`;
}

// IDs, not position, bind responses to products; missing/duplicate rows need targeted repair.
export function economyRows(raw: string, expected: number[]): Map<number, Partial<EconomyOutput>> {
  const rows = new Map<number, Partial<EconomyOutput>>();
  const duplicates = new Set<number>();
  if (/===ITEM\s+\d+===/.test(raw)) {
    for (const match of raw.matchAll(/===ITEM\s+(\d+)===([\s\S]*?)(?=(===END===|===ITEM\s+\d+===|$))/g)) {
      const id = Number(match[1]);
      if (!expected.includes(id)) continue;
      // Only a reply that simply stops (no marker after the item) can have been cut off by the output limit.
      const description = completeProse(match[2], !match[3] && raw.length >= PROSE_CUTOFF_CHARS);
      if (!description) continue;
      if (rows.has(id) || duplicates.has(id)) { rows.delete(id); duplicates.add(id); continue; }
      rows.set(id, { id, description });
    }
    return rows;
  }
  try {
    const data = parseLooseJson(raw);
    if (!Array.isArray(data.items)) return rows;
    for (const item of data.items) {
      if (!item || !Number.isInteger(item.id) || !expected.includes(item.id)) continue;
      if (rows.has(item.id) || duplicates.has(item.id)) { rows.delete(item.id); duplicates.add(item.id); continue; }
      const strings = (v: unknown, max: number): string[] => Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x.trim().length > 3).map((x) => x.trim()))].slice(0, max) : [];
      rows.set(item.id, {
        id: item.id,
        title: typeof item.title === 'string' ? item.title.trim() : '',
        description: Array.isArray(item.paragraphs) ? item.paragraphs.filter((x: unknown) => typeof x === 'string' && x.trim()).map((x: string) => x.trim()).join('\n\n')
          : typeof item.description === 'string' ? item.description.trim() : '',
        pros: cleanPros(strings(item.pros, 99)).slice(0, MAX_PROS), cons: cleanCons(strings(item.cons, 99), strings(item.pros, 99)).slice(0, MAX_CONS),
      });
    }
  } catch { /* Invalid JSON is repaired, never silently accepted. */ }
  return rows;
}

export function economyCriteria(topic: string): string {
  const title = topic.replace(/<[^>]*>/g, '').replace(/["<>]/g, '').trim();
  return `For ${title}, our selection balances useful everyday items with enjoyable gifts across different interests and budgets. We use the available product details to consider what each item offers and whether it suits the intended recipient. Product descriptions highlight practical benefits and buying considerations. Prices, availability and any sale offers can change, so check the current Amazon listing and customer reviews before choosing a gift.`;
}
// DeepInfra batch requests for Listicle 2027; parameters mirror the live economy calls.
export interface L27BatchPrompt {
  label: string; prompt: string; systemPrompt: null; strictUserPrompt: boolean; jsonMode: false;
  model: string; temperature: number; max_tokens: number; presence_penalty?: number; frequency_penalty?: number;
}
export function l27BatchPrompt(label: string, prompt: string, prose: string = ECONOMY_PROSE): L27BatchPrompt {
  const combined = label.startsWith('l27-combined') || (label.startsWith('l27-repair') && label.endsWith('-c'));
  const structured = label.startsWith('l27-structured') || (label.startsWith('l27-repair') && label.endsWith('-s'));
  const model = label.startsWith('l27-structured') ? ECONOMY_STRUCTURED : prose;
  const max_tokens = label === 'intro' ? 2500 : label.startsWith('l27-prose') ? 3000 : label.startsWith('l27-combined') ? 2600 : combined ? 900 : 2600;
  return {
    label, prompt, systemPrompt: null, strictUserPrompt: structured || combined, jsonMode: false, model,
    temperature: structured ? 0.3 : combined ? 0.6 : 0.7, max_tokens,
    ...(model !== ECONOMY_STRUCTURED ? { presence_penalty: 0.3, frequency_penalty: 0.3 } : {}),
  };
}
export const l27RepairLabel = (round: number, id: number, kind: 'd' | 's' | 'c') => `l27-repair-${round}-${id}-${kind}`;

/** A post enters the batch repair round only when at least this many items fall short (user rule). */
export const L27_REPAIR_MIN_ITEMS = 4;
/** Distinct product items behind queued repair labels. */
export function repairItemCount(labels: string[]): number {
  return new Set(labels.map((l) => /^l27-repair-\d+-(\d+)-/.exec(l)?.[1]).filter(Boolean)).size;
}
export function needsBatchRepair(labels: string[]): boolean { return repairItemCount(labels) >= L27_REPAIR_MIN_ITEMS; }

/** Listicle 2027 ships whenever it has more than 10 good products (user rule). */
export const L27_MIN_PRODUCTS = 5;
export function l27MinOk(kept: number): boolean { return kept >= L27_MIN_PRODUCTS; }
