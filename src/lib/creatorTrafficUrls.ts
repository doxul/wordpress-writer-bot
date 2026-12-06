/** Full URLs only: relative analytics paths need their domain added before upload. */
export function trafficUrls(text: string): string[] {
  const cells: string[] = []; let cell = ''; let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') { if (quoted && text[i + 1] === '"') { cell += '"'; i++; } else quoted = !quoted; }
    else if ((c === ',' || c === '\n' || c === '\t') && !quoted) { cells.push(cell.trim()); cell = ''; }
    else cell += c;
  }
  if (quoted) throw new Error('CSV has an unclosed quoted field');
  cells.push(cell.trim());
  const seen = new Set<string>(); const result: string[] = [];
  for (const value of cells) {
    if (!/^https?:\/\//i.test(value)) continue;
    const u = new URL(value);
    if (u.username || u.password || u.port) throw new Error('Post URLs cannot include credentials or custom ports');
    u.hash = '';
    // Tracking parameters are not part of the post identity. Preserve WP ID links.
    const id = u.searchParams.get('p'); u.search = ''; if (id) u.searchParams.set('p', id);
    const key = u.hostname.replace(/^www\./, '') + u.pathname.replace(/\/$/, '') + u.search;
    if (!seen.has(key)) { seen.add(key); result.push(u.href); }
  }
  if (!result.length) throw new Error('Add full post URLs including https:// and the website domain');
  return result;
}
