// Pull the Amazon products already on a post, in page order (one per ASIN).
export interface ExistingProduct { asin: string; title: string; imageUrl: string; features: string[] }

const decode = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/&#8217;|&#039;|&rsquo;/g, "'").replace(/&amp;|&#038;/g, '&')
  .replace(/&quot;|&#8220;|&#8221;/g, '"').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

export function extractExistingProducts(html: string): ExistingProduct[] {
  const out: ExistingProduct[] = [];
  const seen = new Set<string>();
  const re = /amazon\.[a-z.]+\/(?:[^"'\s>]*?\/)?dp\/([A-Z0-9]{10})/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const asin = m[1].toUpperCase();
    if (seen.has(asin)) continue;
    seen.add(asin);
    const start = m.index;
    // Section = from this ASIN to the next new ASIN.
    let end = html.length;
    const re2 = new RegExp(re.source, 'gi'); re2.lastIndex = start + 10;
    let n: RegExpExecArray | null;
    while ((n = re2.exec(html))) { if (n[1].toUpperCase() !== asin) { end = n.index; break; } }
    const sec = html.slice(Math.max(0, html.lastIndexOf('<', start)), end);
    let title = '';
    for (const a of sec.matchAll(/<a\b[^>]*dp\/[A-Z0-9]{10}[^>]*>([\s\S]*?)<\/a>/gi)) {
      const t = decode(a[1]).replace(/^\d+\s*[.)]\s*/, '');
      if (t && !/check price|view on amazon|buy now|see on amazon|amazon/i.test(t)) { title = t; break; }
    }
    const img = sec.match(/<img\b[^>]*src=["']([^"']*(?:media-amazon|images-amazon|ssl-images)[^"']*)["']/i);
    const alt = sec.match(/<img\b[^>]*alt=["']([^"']+)["']/i);
    if (!title && alt) title = decode(alt[1]);
    const features = [...sec.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map((p) => decode(p[1]))
      .filter((t) => t.length > 30 && !/check price|on amazon/i.test(t)).slice(0, 4);
    if (!title || !img) continue;
    out.push({ asin, title, imageUrl: img[1], features });
  }
  return out;
}
