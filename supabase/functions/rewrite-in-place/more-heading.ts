// Mirrors generate-post/listicle-top3.ts moreHeading (functions can't share across dirs).
export function moreHeading(topic: string, count: number, year = '2026'): string {
  let s = (topic || '').replace(/\s+/g, ' ').trim();
  const lead = /^(the|our|my|best|top\s*\d+|top|\d+\s+best|\d+\s+top|\d+\s+more|\d+)\s+/i;
  let prev = '';
  while (prev !== s) { prev = s; s = s.replace(lead, '').trim(); }
  s = s.replace(/\s*(\bin\s+)?\b(19|20)\d{2}\s*$/i, '').trim();
  return `${count} More ${s} in ${year}`;
}
const H = /(<h2[^>]*margin:\s*40px 0 30px 0;[^>]*>)([^<]*)(<\/h2>)/i;
/** Swap the lower-list heading. Returns null when not found. */
export function fixMoreHeading(html: string): { html: string; old: string; neu: string } | null {
  const m = html.match(H);
  if (!m) return null;
  const n = Number(m[2].match(/^\s*(?:top\s*)?(\d+)/i)?.[1] || 10);
  const neu = moreHeading(m[2].replace(/&#8217;/g, "'").replace(/&amp;/g, '&'), n);
  return { html: html.replace(H, `$1${neu}$3`), old: m[2], neu };
}
