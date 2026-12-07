import { creatorAffiliateUrl } from '../_shared/creator-links.ts';
export const FEATURED_PICK_RATING = '9.5';
const featuredRating = () => `<p style="font-size:1.1rem;font-weight:700;color:#FA5FAA;margin:0 0 12px 0;">${FEATURED_PICK_RATING}/10</p>`;
const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
export function publicUrl(input: string): URL {
  const u = new URL(input);
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password || u.port || /^(localhost|.*\.local|.*\.internal)$/.test(u.hostname) || /^[\d.]+$/.test(u.hostname) || u.hostname.includes(':')) throw new Error('Use a public website post URL');
  u.hash = ''; return u;
}
export function siteBase(input: string) { return publicUrl(/^https?:\/\//i.test(input) ? input : `https://${input}`); }
export function sameSite(input: string, base: string): boolean {
  const u = publicUrl(input); const b = siteBase(base);
  const host = (x: URL) => x.hostname.toLowerCase().replace(/^www\./, '');
  return host(u) === host(b) && u.pathname.startsWith(b.pathname.replace(/\/$/, '') + '/');
}
export function snapshot(p: any) { return { title: p.title.raw, slug: p.slug, link: p.link, featured_media: p.featured_media, date: p.date, date_gmt: p.date_gmt, author: p.author, status: p.status }; }
export function metadataUnchanged(before: Record<string, unknown>, after: Record<string, unknown>) { return Object.keys(before).every(k => before[k] === after[k]); }
export function alreadyHasProduct(content: string, asin: string) {
  return new RegExp(`(?:/dp/|/gp/product/|data-asin=["'])${asin}(?:[/?"'&#]|$)`, 'i').test(content);
}
function legacyPrepend(content: string, p: { id: string; asin: string; title: string; image_url: string; affiliate_url: string; features: string[] }, tag: string): string {
  if (!tag.trim()) throw new Error('Save this website’s Amazon affiliate tag first');
  if (!/^[a-z0-9]{10}$/i.test(p.asin)) throw new Error('Invalid ASIN');
  if (alreadyHasProduct(content, p.asin) || content.includes('<!-- creator-featured:')) throw new Error('This post already contains the product or a featured creator pick');
  const image = publicUrl(p.image_url); if (image.protocol !== 'https:') throw new Error('Product image must use HTTPS');
  const href = escape(creatorAffiliateUrl(p.affiliate_url, p.asin, tag));
  const facts = p.features.slice(0, 3).map(x => `<li>${escape(x)}</li>`).join('');
  // Add a standalone block before the first product, leaving every original byte in place.
  const card = `<!-- wp:html -->\n<!-- creator-featured:${p.id} -->\n<section class="creator-featured-pick" data-asin="${p.asin}" aria-label="Featured pick"><p><strong>Featured Pick</strong></p><h2>${escape(p.title)}</h2><a href="${href}" target="_blank" rel="nofollow sponsored noopener"><img src="${escape(image.href)}" alt="${escape(p.title)}" width="360" height="360" style="max-width:100%;height:auto" loading="lazy"></a>${facts ? `<ul>${facts}</ul>` : ''}${featuredRating()}<p><a href="${href}" target="_blank" rel="nofollow sponsored noopener">Buy on Amazon</a></p></section>\n<!-- /wp:html -->\n`;
  const positions = [content.search(/<!-- wp:html -->\s*(?:<[^>]+>\s*)*<[^>]+class=["'][^"']*(?:product-block-flex|product-card|l27-card)/i), content.search(/<(?:div|article|section)\b[^>]*class=["'][^"']*(?:product-block-flex|product-card|l27-card)/i)].filter(n => n >= 0);
  let at = positions.length ? Math.min(...positions) : 0;
  // Never insert into the middle of a Gutenberg block. For classic HTML, use the containing opening tag.
  const opening = content.lastIndexOf('<!-- wp:', at), closing = content.lastIndexOf('<!-- /wp:', at);
  if (opening > closing) at = opening;
  return content.slice(0, at) + card + content.slice(at);
}

/** End index (exclusive) of the <div> element opening at `start`, by tag depth. */
function divEnd(html: string, start: number): number {
  const re = /<\/?div\b[^>]*>/gi; re.lastIndex = start; let depth = 0, m: RegExpExecArray | null;
  while ((m = re.exec(html))) { depth += m[0][1] === '/' ? -1 : 1; if (!depth) return re.lastIndex; }
  return -1;
}
type Pick = { id: string; asin: string; title: string; image_url: string; affiliate_url: string; features: string[] };
/** Puts the pick in the middle card of a "Top 3" box; without one, as the first product in the list. */
export function placePick(content: string, p: Pick, tag: string): string {
  const fallback = legacyPrepend(content, p, tag); // validates tag/ASIN/duplicates and covers posts without a top-3 box
  const row = content.search(/<div\b[^>]*class=["'][^"']*\btop3-row\b/i);
  if (row < 0) return fallback;
  const rowEnd = divEnd(content, row); if (rowEnd < 0) return fallback;
  const cards: number[] = []; const re = /<div\b[^>]*class=["'][^"']*\btop3-card\b[^"']*["'][^>]*>/gi; re.lastIndex = row;
  let m: RegExpExecArray | null; while ((m = re.exec(content)) && m.index < rowEnd) cards.push(m.index);
  if (cards.length < 2) return fallback;
  const start = cards[1], end = divEnd(content, start); if (end < 0) return fallback;
  const card = content.slice(start, end), open = card.match(/^<div\b[^>]*>/)![0];
  const inner = card.slice(open.length), badgeEnd = /^\s*<div\b/i.test(inner) ? divEnd(inner, inner.search(/<div\b/i)) : -1;
  const badge = badgeEnd > 0 ? inner.slice(0, badgeEnd) : '';
  const image = publicUrl(p.image_url), href = escape(creatorAffiliateUrl(p.affiliate_url, p.asin, tag));
  const body = `<!-- creator-featured:${p.id} --><img src="${escape(image.href)}" alt="${escape(p.title)}" data-asin="${p.asin}" style="max-width:100%;height:170px;object-fit:contain;box-shadow:none !important;" width="500" height="500" /><p style="font-weight:700;font-size:1rem;margin:12px 0 6px 0;line-height:1.35;color:#1a202c;">${escape(p.title)}</p>\n${featuredRating()}\n<a href="${href}" target="_blank" rel="nofollow sponsored noopener" class="amzbutton" style="text-decoration:none !important;">Buy on Amazon</a>`;
  return content.slice(0, start) + open.replace(/class=(["'])/, 'class=$1creator-featured-pick ') + badge + body + '</div>' + content.slice(end);
}
export const prependPick = placePick;
