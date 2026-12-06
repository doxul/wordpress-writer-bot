/** Resolve uploaded analytics paths only against an explicitly selected connected site. */
export function trafficUrls(text: string, siteUrl?: string): string[] {
  let base: URL | undefined;
  if (siteUrl) {
    base = new URL(/^https?:\/\//i.test(siteUrl) ? siteUrl : `https://${siteUrl}`);
    if (!/^https?:$/.test(base.protocol) || base.username || base.password || base.port) throw new Error('Choose a valid connected website');
  }
  const rows: string[][] = []; let cells: string[] = []; let cell = ''; let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') { if (quoted && text[i + 1] === '"') { cell += '"'; i++; } else quoted = !quoted; }
    else if ((c === ',' || c === '\n' || c === '\t') && !quoted) {
      cells.push(cell.trim()); cell = '';
      if (c === '\n') { rows.push(cells); cells = []; }
    }
    else cell += c;
  }
  if (quoted) throw new Error('CSV has an unclosed quoted field');
  cells.push(cell.trim());
  rows.push(cells);
  const pathColumn = rows[0]?.findIndex(value => /^(?:slug|url slug|post slug|url|post url|page|page url|page path|page path and screen class|landing page|landing page \+ query string|path|permalink|link)$/i.test(value.replace(/^\uFEFF/, ''))) ?? -1;
  const values = pathColumn >= 0 ? rows.slice(1).map(row => row[pathColumn] || '') : rows.flat();
  const seen = new Set<string>(); const result: string[] = [];
  for (const value of values) {
    if (!value || value.startsWith('//') || /[\\\s]/.test(value)) continue;
    const full = /^https?:\/\//i.test(value);
    if (!full && (!base || value.includes(':') || (!value.startsWith('/') && !/^[\p{L}\p{N}_%-]+(?:[\/-][\p{L}\p{N}_%-]+)*\/?(?:\?[^\s]*)?$/u.test(value)) || (/^\d+(?:\.\d+)?$/.test(value)) || (pathColumn < 0 && !value.startsWith('/') && !value.includes('-')))) continue;
    const u = full ? new URL(value) : new URL(`${base?.pathname.replace(/\/$/, '')}/${value.replace(/^\/+/, '')}`, base);
    if (u.username || u.password || u.port) throw new Error('Post URLs cannot include credentials or custom ports');
    if (base && u.hostname.replace(/^www\./, '') !== base.hostname.replace(/^www\./, '')) throw new Error('A post URL belongs to another website. Choose its site before uploading.');
    u.hash = '';
    // Tracking parameters are not part of the post identity. Preserve WP ID links.
    const id = u.searchParams.get('p'); u.search = ''; if (id) u.searchParams.set('p', id);
    const key = u.hostname.replace(/^www\./, '') + u.pathname.replace(/\/$/, '') + u.search;
    if (!seen.has(key)) { seen.add(key); result.push(u.href); }
  }
  if (!result.length) throw new Error(base ? 'No post slugs or URLs found in the uploaded list' : 'Choose a website for slugs, or add full post URLs including https:// and the website domain');
  return result;
}
