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
