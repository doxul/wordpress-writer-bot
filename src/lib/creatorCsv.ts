export type CreatorImport = { input: string; commission: string; end_date: string; campaign: string; keywords: string; audience: string };

/** RFC-style quoted fields, including commas and newlines. */
export function parseCreatorCsv(text: string): CreatorImport[] {
  const rows: string[][] = []; let row: string[] = []; let cell = ''; let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') { cell += '"'; i++; } else quoted = !quoted;
    } else if (c === ',' && !quoted) { row.push(cell); cell = ''; }
    else if (c === '\n' && !quoted) { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (quoted) throw new Error('CSV has an unclosed quoted field');
  if (cell || row.length) { row.push(cell.replace(/\r$/, '')); rows.push(row); }
  const header = rows.shift()?.map((c) => c.trim().replace(/^\uFEFF/, '').toLowerCase()) || [];
  const key = ['asin', 'url', 'link'].find((k) => header.includes(k));
  if (!key) throw new Error('CSV needs an asin, url or link column');
  return rows.filter((r) => r.some((c) => c.trim())).map((r) => {
    const get = (name: string) => r[header.indexOf(name)]?.trim() || '';
    return { input: get(key), commission: get('commission'), end_date: get('end_date'), campaign: get('campaign'), keywords: get('keywords'), audience: get('audience') };
  });
}