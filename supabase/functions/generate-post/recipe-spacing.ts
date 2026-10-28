// Recipe readability: split long prose into short paragraphs and direction
// steps into one sentence per line. Kept local and tested.
export function splitSentences(text: string): string[] {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (!t) return [];
  return (t.match(/[^.!?]+(?:[.!?]+["')\]]*|$)/g) || [t]).map((s) => s.trim()).filter(Boolean);
}

// Split prose into between min and max paragraphs of roughly equal sentence count.
// Existing headings/HTML blocks are left alone.
export function spreadParagraphs(prose: string, min: number, max: number): string[] {
  const parts = String(prose || '').replace(/<\/p>\s*<p[^>]*>/gi, '\n\n').replace(/<\/?p[^>]*>/gi, '')
    .split(/\n\s*\n/).map((s) => s.trim()).filter(Boolean);
  const out: string[] = [];
  let buf: string[] = [];
  const flush = () => {
    if (!buf.length) return;
    const sentences = buf.flatMap(splitSentences);
    buf = [];
    const n = Math.max(1, Math.min(max, sentences.length < min ? sentences.length : Math.max(min, Math.ceil(sentences.length / 2))));
    const per = Math.ceil(sentences.length / n);
    for (let i = 0; i < sentences.length; i += per) out.push(sentences.slice(i, i + per).join(' '));
  };
  for (const p of parts) {
    if (/^<(h[2-4]|div|ul|ol|table|figure)/i.test(p) || /^#{2,4}\s/.test(p)) { flush(); out.push(p); }
    else buf.push(p);
  }
  flush();
  return out;
}

export function stepLinesHtml(text: string): string {
  const s = splitSentences(text);
  return s.length > 1 ? s.join('<br>') : String(text || '');
}

export function wordCount(text: string): number {
  return String(text || '').replace(/<[^>]*>/g, ' ').split(/\s+/).filter(Boolean).length;
}

// Split step text into sentences without breaking on decimals ("1.5"),
// temperatures ("350°F.") mid-text or common abbreviations.
const ABBR = /\b(?:approx|appr|tbsp|tsp|oz|lb|lbs|min|mins|hr|hrs|fig|no|vs|e\.g|i\.e|etc|deg|pkg|qt|pt|st|dr|mr|mrs)\.$/i;
export function splitStepSentences(text: string): string[] {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (!t) return [];
  const pieces = t.split(/(?<=[.!?]["')\]]*)\s+(?=["'(]?[A-Z0-9])/);
  const out: string[] = [];
  for (const p of pieces) {
    const prev = out[out.length - 1];
    if (prev && ABBR.test(prev)) out[out.length - 1] = `${prev} ${p}`;
    else out.push(p);
  }
  // Merge tiny fragments (< 3 words) into the previous sentence.
  const merged: string[] = [];
  for (const s of out) {
    if (merged.length && wordCount(s) < 3) merged[merged.length - 1] += ` ${s}`;
    else merged.push(s);
  }
  return merged;
}

export function flattenSteps(steps: Array<{ text?: string } | string>): Array<{ step: number; text: string }> {
  const sentences = (steps || []).flatMap((s: any) => splitStepSentences(typeof s === 'string' ? s : s?.text));
  return sentences.map((text, i) => ({ step: i + 1, text }));
}
