// Info List item pictures: brand logos, product shots and app/website screenshots.
// The biography photo search (headshot queries, human-face check) rejected all of these.

export type ItemImageCandidate = { url: string; title?: string; pageUrl?: string; width?: number; height?: number; official?: boolean };

const GENERIC = new Set(['the', 'and', 'for', 'app', 'apps', 'inc', 'llc', 'ltd', 'com', 'pro', 'plus', 'best', 'top', 'online', 'official', 'platform', 'software', 'tool', 'tools', 'service', 'services']);
const BLOCKED_HOSTS = /(shutterstock|alamy|gettyimages|istockphoto|dreamstime|123rf|depositphotos|pinterest|pinimg|facebook|fbcdn|instagram|tiktok|lookaside|ytimg|youtube|gstatic)/i;

export function itemNameTokens(name: string): string[] {
  const all = String(name || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').split(/\s+/).filter(Boolean);
  const strong = all.filter((t) => t.length >= 3 && !GENERIC.has(t));
  return strong.length ? strong : all.filter((t) => t.length >= 2);
}

export function hostOf(url: string): string {
  try { return new URL(url).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; }
}

// "best day trading platforms for beginners" -> "day trading platform"
export function topicHint(topic: string): string {
  const core = String(topic || '').toLowerCase()
    .replace(/\b(the|best|top|\d+|free|cheap|cheapest|good|great|popular|leading)\b/g, ' ')
    .replace(/\b(for|in|of|to|with|under|near)\b.*$/, ' ')
    .replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const words = core.split(' ').filter(Boolean).slice(0, 4);
  if (!words.length) return '';
  const last = words[words.length - 1];
  if (last.length > 3 && /[^s]s$/.test(last)) words[words.length - 1] = last.slice(0, -1);
  return words.join(' ');
}

export function infolistImageQueries(name: string, topic: string): string[] {
  const n = String(name || '').replace(/\s+/g, ' ').trim();
  if (!n) return [];
  const hint = topicHint(topic);
  const lower = n.toLowerCase();
  const first = hint && !lower.includes(hint) ? `${n} ${hint}` : n;
  return [first, `${n} logo`];
}

// A made-up website address must not supply the picture: the host has to carry the item's name.
export function hostMatchesItem(websiteUrl: string, name: string): boolean {
  const host = hostOf(websiteUrl).replace(/[^a-z0-9]/g, '');
  if (!host) return false;
  const joined = itemNameTokens(name).join('');
  return itemNameTokens(name).some((t) => t.length >= 4 && host.includes(t)) || (joined.length >= 3 && host.includes(joined));
}

export function ogImageFromHtml(html: string, baseUrl: string): string {
  const head = String(html || '').slice(0, 200000);
  for (const prop of ['og:image:secure_url', 'og:image', 'twitter:image', 'twitter:image:src']) {
    const a = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*content=["']([^"']+)["']`, 'i').exec(head);
    const b = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["']${prop}["']`, 'i').exec(head);
    const raw = (a?.[1] || b?.[1] || '').replace(/&amp;/g, '&').trim();
    if (!raw) continue;
    try {
      const u = new URL(raw, baseUrl);
      if (/^https?:$/.test(u.protocol)) return u.toString();
    } catch { /* next */ }
  }
  return '';
}

// Higher is better; null = never use. Free relevance check before any paid photo check.
export function scoreItemCandidate(c: ItemImageCandidate, name: string, websiteUrl = ''): number | null {
  if (!/^https?:\/\//i.test(c.url || '')) return null;
  const imgHost = hostOf(c.url);
  const pageHost = hostOf(c.pageUrl || '');
  if (BLOCKED_HOSTS.test(imgHost) || BLOCKED_HOSTS.test(pageHost)) return null;
  if (c.width && c.width < 200) return null;
  if (c.height && c.height < 100) return null;
  if (c.width && c.height) {
    const ratio = c.width / c.height;
    if (ratio > 4.5 || ratio < 0.45) return null;
  }
  if (c.official) return 100;
  const tokens = itemNameTokens(name);
  if (!tokens.length) return null;
  const blob = `${c.url} ${c.title || ''} ${c.pageUrl || ''}`.toLowerCase().replace(/[^a-z0-9]+/g, ' ');
  const squashed = blob.replace(/ /g, '');
  const hits = tokens.filter((t) => blob.includes(t) || squashed.includes(t)).length;
  if (!hits) return null;
  let score = hits === tokens.length ? 40 : 15;
  const official = hostOf(websiteUrl);
  if (official && hostMatchesItem(websiteUrl, name) && (imgHost.endsWith(official) || pageHost.endsWith(official))) score += 25;
  if ((c.width || 0) >= 600) score += 10;
  if (c.width && c.height && c.width >= c.height) score += 5;
  return score;
}

export function rankItemCandidates(cands: ItemImageCandidate[], name: string, websiteUrl = '', limit = 3): Array<ItemImageCandidate & { score: number }> {
  const seen = new Set<string>();
  const scored: Array<ItemImageCandidate & { score: number; order: number }> = [];
  cands.forEach((c, order) => {
    const key = String(c.url || '').trim();
    if (!key || seen.has(key)) return;
    seen.add(key);
    const score = scoreItemCandidate(c, name, websiteUrl);
    if (score !== null) scored.push({ ...c, score, order });
  });
  return scored.sort((a, b) => b.score - a.score || a.order - b.order).slice(0, limit).map(({ order: _o, ...rest }) => rest);
}

// When the photo checker cannot answer, only a picture whose address/caption carries the full name is trusted.
export const ITEM_TRUSTED_SCORE = 40;

export function itemVisionPrompt(name: string, topic: string): { system: string; user: string } {
  return {
    system: 'You validate pictures for list articles about products, apps, websites, companies, services, places or people. Logos, app or website screenshots, product photos and official brand graphics are ALL acceptable. Reply with ONLY a JSON object {"ok":bool,"person":"what you see","reason":"..."}.',
    user: `Article: "${topic}". List item: "${name}".\n\nAccept the image if it clearly represents "${name}": its logo, a screenshot of its app or website, a photo of the product, its official brand graphic, or (if it is a person or place) a clear photo of it.\nReject if: it shows a different brand, product or person; nothing in it relates to "${name}"; it is a collage or comparison of several brands; it is a generic stock photo; it is blurry or tiny; or it is covered by a stock-agency watermark.\n\nReply with JSON: {"ok": true, "person": "<what you see>"} if it passes. Otherwise {"ok": false, "person": "<what you see>", "reason": "<short reason>"}.`,
  };
}

// Stable, readable file name for a saved title banner.
export function bannerFileName(topic: string, hash: string): string {
  const slug = String(topic || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'banner';
  return `banners/${slug}-${String(hash || '').replace(/[^a-z0-9]/gi, '').slice(0, 10) || '0'}.jpg`;
}
