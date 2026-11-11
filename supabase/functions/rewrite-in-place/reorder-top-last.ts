// Moves the Top-3 picks (first 3 product blocks of the lower list) to the end and renumbers.
const OPEN = '<div style="background:#ffffff;border:1px solid #e2e8f0;border-radius:8px;padding:25px;margin:30px 0;">';
const H2 = /<h2[^>]*margin:\s*40px 0 30px 0;[^>]*>[^<]*<\/h2>/i;
const urls = (s: string) => [...s.matchAll(/class="amzbutton"/g)].length ? [...s.matchAll(/<a href="([^"]+)"[^>]*class="amzbutton"/g)].map((m) => m[1]) : [];
function blockEnd(html: string, start: number): number {
  const re = /<\/?div\b[^>]*>/gi; re.lastIndex = start; let d = 0, m;
  while ((m = re.exec(html))) { d += m[0][1] === '/' ? -1 : 1; if (d === 0) return re.lastIndex; }
  return -1;
}
export type ReorderResult = { html: string } | { skip: string };
export function reorderTopLast(html: string): ReorderResult {
  const h = html.match(H2); if (!h || h.index == null) return { skip: 'no_heading' };
  const listStart = h.index + h[0].length;
  const top3 = new Set(urls(html.slice(0, h.index)));
  const blocks: { s: number; e: number }[] = [];
  let i = html.indexOf(OPEN, listStart);
  while (i !== -1) { const e = blockEnd(html, i); if (e < 0) return { skip: 'unbalanced' }; blocks.push({ s: i, e }); i = html.indexOf(OPEN, e); }
  if (blocks.length < 4) return { skip: 'too_few' };
  const bodies = blocks.map((b) => html.slice(b.s, b.e));
  const isTop = bodies.map((b) => top3.has(urls(b)[0] || ''));
  const nTop = isTop.filter(Boolean).length;
  if (nTop === 0) return { skip: 'no_match' };
  // Already done: top picks are exactly the trailing blocks.
  if (isTop.slice(-nTop).every(Boolean)) return { skip: 'already' };
  const order = [...bodies.filter((_, k) => !isTop[k]), ...bodies.filter((_, k) => isTop[k])]
    .map((b, k) => b.replace(/(<h3 class="amztitle"[^>]*>)\s*\d+\.\s*/, `$1${k + 1}. `));
  let out = '', last = listStart;
  // Keep any separators between blocks in place; swap block bodies in order.
  blocks.forEach((b, k) => { out += html.slice(last, b.s) + order[k]; last = b.e; });
  return { html: html.slice(0, listStart) + out + html.slice(last) };
}
