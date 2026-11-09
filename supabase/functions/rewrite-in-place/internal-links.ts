// Internal-link carry-over for in-place rewrites: links found in the old post body
// that point to the same site are re-applied to the new body.

export interface InternalLink { href: string; anchor: string }

const decode = (s: string) => s
  .replace(/<[^>]+>/g, '')
  .replace(/&amp;/g, '&').replace(/&#8217;|&rsquo;/g, "'").replace(/&#8211;|&ndash;/g, '-')
  .replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'")
  .replace(/\s+/g, ' ').trim();

const hostOf = (u: string) => {
  try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; }
};

/** Normalised path used to compare links ("/a-b/" == "https://www.site.com/a-b"). */
export function linkKey(href: string): string {
  try { return new URL(href).pathname.replace(/\/+$/, '').toLowerCase(); } catch { return href; }
}

/** Same-site links (not the post itself, not wp-content files), deduped by path. */
export function extractInternalLinks(html: string, siteHost: string, selfLink = ''): InternalLink[] {
  const host = siteHost.replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '').toLowerCase();
  const self = selfLink ? linkKey(selfLink) : '';
  const out: InternalLink[] = [];
  const seen = new Set<string>();
  const re = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    let href = m[1].trim();
    if (href.startsWith('/') && !href.startsWith('//')) href = `https://${host}${href}`;
    if (hostOf(href) !== host) continue;
    const key = linkKey(href);
    if (!key || key === '' || key === self || /\/wp-(content|admin|json)\b|\/(tag|category|author|page)\//.test(key)) continue;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ href: href.split('#')[0], anchor: decode(m[2]) });
  }
  return out;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Re-insert links: first link the same anchor words inside a plain <p> (outside
 * existing links/headings/buttons), then list the rest under "Related Gift Guides".
 */
export function reinsertLinks(html: string, links: InternalLink[], titleFor: (l: InternalLink) => string = (l) => l.anchor):
  { html: string; inline: number; listed: number } {
  let out = html;
  let inline = 0;
  const rest: InternalLink[] = [];
  for (const l of links) {
    const words = l.anchor.trim();
    let placed = false;
    if (words.length >= 4 && words.split(' ').length <= 12) {
      const wordRe = new RegExp(`(^|[^\\w>])(${esc(words)})(?=[^\\w]|$)`, 'i');
      out = out.replace(/<p\b[^>]*>[\s\S]*?<\/p>/gi, (para) => {
        if (placed || /<a\b/i.test(para) && new RegExp(`>[^<]*${esc(words)}[^<]*</a>`, 'i').test(para)) return para;
        // Only touch text segments, never inside tags or existing anchors.
        let inAnchor = false;
        const parts = para.split(/(<[^>]+>)/);
        for (let i = 0; i < parts.length && !placed; i++) {
          const p = parts[i];
          if (p.startsWith('<')) { if (/^<a\b/i.test(p)) inAnchor = true; else if (/^<\/a>/i.test(p)) inAnchor = false; continue; }
          if (inAnchor || !wordRe.test(p)) continue;
          parts[i] = p.replace(wordRe, (_m, pre, w) => `${pre}<a href="${l.href}">${w}</a>`);
          placed = true;
        }
        return parts.join('');
      });
    }
    if (placed) inline++; else rest.push(l);
  }
  if (rest.length) {
    const items = rest.map((l) => `<li><a href="${l.href}">${titleFor(l).replace(/</g, '&lt;')}</a></li>`).join('');
    const block = `\n<div class="related-gift-guides" style="margin:40px 0;"><h2>Related Gift Guides</h2><ul>${items}</ul></div>`;
    // Put it right after the article; inside the top3 wrapper if present.
    out = /<\/div>\s*$/.test(out) && /class="top3-post"/.test(out) ? out.replace(/<\/div>\s*$/, `${block}\n</div>`) : out + block;
  }
  return { html: out, inline, listed: rest.length };
}

/** Which saved links are missing from the published body. */
export function missingLinks(html: string, links: InternalLink[]): InternalLink[] {
  const present = new Set<string>();
  const re = /href=["']([^"']+)["']/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) present.add(linkKey(m[1]));
  return links.filter((l) => !present.has(linkKey(l.href)));
}
