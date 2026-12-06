import { creatorAffiliateUrl } from '../_shared/creator-links.ts';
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
export function prependPick(content: string, p: { id: string; asin: string; title: string; image_url: string; affiliate_url: string; features: string[] }, tag: string): string {
  if (!tag.trim()) throw new Error('Save this website’s Amazon affiliate tag first');
  if (!/^[a-z0-9]{10}$/i.test(p.asin)) throw new Error('Invalid ASIN');
  if (alreadyHasProduct(content, p.asin) || content.includes('<!-- creator-featured:')) throw new Error('This post already contains the product or a featured creator pick');
  const image = publicUrl(p.image_url); if (image.protocol !== 'https:') throw new Error('Product image must use HTTPS');
  const href = escape(creatorAffiliateUrl(p.affiliate_url, p.asin, tag));
  const facts = p.features.slice(0, 3).map(x => `<li>${escape(x)}</li>`).join('');
  // Add a standalone block before the first product, leaving every original byte in place.
  const card = `<!-- wp:html -->\n<!-- creator-featured:${p.id} -->\n<section class="creator-featured-pick" data-asin="${p.asin}" aria-label="Featured pick"><p><strong>Featured Pick</strong></p><h2>${escape(p.title)}</h2><a href="${href}" target="_blank" rel="nofollow sponsored noopener"><img src="${escape(image.href)}" alt="${escape(p.title)}" width="360" height="360" style="max-width:100%;height:auto" loading="lazy"></a>${facts ? `<ul>${facts}</ul>` : ''}<p><a href="${href}" target="_blank" rel="nofollow sponsored noopener">Buy on Amazon</a></p></section>\n<!-- /wp:html -->\n`;
  const positions = [content.search(/<!-- wp:html -->\s*(?:<[^>]+>\s*)*<[^>]+class=["'][^"']*(?:product-block-flex|product-card|l27-card)/i), content.search(/<(?:div|article|section)\b[^>]*class=["'][^"']*(?:product-block-flex|product-card|l27-card)/i)].filter(n => n >= 0);
  let at = positions.length ? Math.min(...positions) : 0;
  // Never insert into the middle of a Gutenberg block. For classic HTML, use the containing opening tag.
  const opening = content.lastIndexOf('<!-- wp:', at), closing = content.lastIndexOf('<!-- /wp:', at);
  if (opening > closing) at = opening;
  return content.slice(0, at) + card + content.slice(at);
}
