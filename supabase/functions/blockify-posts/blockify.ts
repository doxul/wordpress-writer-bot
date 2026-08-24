// Pure HTML -> Gutenberg block converter used by blockify-posts.
// No Deno/Supabase imports so it can be unit-tested in isolation.

export const MARKER = '<!-- BLOCKIFIED-V1 -->';

const VOID_TAGS = new Set(['img', 'br', 'hr', 'input', 'meta', 'link', 'source', 'area', 'col', 'embed', 'track', 'wbr']);
const RAW_TEXT_TAGS = new Set(['script', 'style']);

// ===================== HTML top-level scanner =====================

type Node =
  | { kind: 'text'; raw: string }
  | { kind: 'comment'; raw: string }
  | { kind: 'element'; raw: string; tag: string; attrs: string; inner: string; selfClosing: boolean };

/** Splits an HTML string into its TOP-LEVEL nodes, keeping every byte. */
function scanNodes(html: string): Node[] {
  const nodes: Node[] = [];
  let i = 0;
  const len = html.length;

  while (i < len) {
    const lt = html.indexOf('<', i);
    if (lt === -1) {
      const raw = html.slice(i);
      if (raw.trim()) nodes.push({ kind: 'text', raw });
      break;
    }
    if (lt > i) {
      const raw = html.slice(i, lt);
      if (raw.trim()) nodes.push({ kind: 'text', raw });
    }

    // comment / doctype / processing instruction
    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 4);
      const stop = end === -1 ? len : end + 3;
      nodes.push({ kind: 'comment', raw: html.slice(lt, stop) });
      i = stop;
      continue;
    }
    if (html.startsWith('<!', lt) || html.startsWith('<?', lt)) {
      const end = html.indexOf('>', lt);
      const stop = end === -1 ? len : end + 1;
      nodes.push({ kind: 'comment', raw: html.slice(lt, stop) });
      i = stop;
      continue;
    }

    const tagMatch = /^<([a-zA-Z][a-zA-Z0-9:-]*)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>/.exec(html.slice(lt));
    if (!tagMatch) {
      // stray '<' — treat as text
      const raw = html.slice(lt, lt + 1);
      nodes.push({ kind: 'text', raw });
      i = lt + 1;
      continue;
    }

    const tag = tagMatch[1].toLowerCase();
    const attrs = tagMatch[2] || '';
    const openEnd = lt + tagMatch[0].length;

    if (VOID_TAGS.has(tag) || tagMatch[3] === '/') {
      nodes.push({ kind: 'element', raw: html.slice(lt, openEnd), tag, attrs, inner: '', selfClosing: true });
      i = openEnd;
      continue;
    }

    if (RAW_TEXT_TAGS.has(tag)) {
      const closeIdx = html.toLowerCase().indexOf(`</${tag}`, openEnd);
      if (closeIdx === -1) {
        nodes.push({ kind: 'element', raw: html.slice(lt), tag, attrs, inner: html.slice(openEnd), selfClosing: false });
        break;
      }
      const gt = html.indexOf('>', closeIdx);
      const stop = gt === -1 ? len : gt + 1;
      nodes.push({ kind: 'element', raw: html.slice(lt, stop), tag, attrs, inner: html.slice(openEnd, closeIdx), selfClosing: false });
      i = stop;
      continue;
    }

    // Find the matching close tag, honouring nesting of the same tag name.
    let depth = 1;
    let cursor = openEnd;
    let closeStart = -1;
    let closeEnd = -1;
    const lower = html.toLowerCase();
    while (cursor < len) {
      const nextOpen = lower.indexOf(`<${tag}`, cursor);
      const nextClose = lower.indexOf(`</${tag}`, cursor);
      if (nextClose === -1) break;
      const openIsValid = nextOpen !== -1 && nextOpen < nextClose &&
        /^[\s>/]/.test(html.slice(nextOpen + tag.length + 1, nextOpen + tag.length + 2) || ' ');
      if (openIsValid) {
        depth++;
        cursor = nextOpen + tag.length + 1;
        continue;
      }
      depth--;
      const gt = html.indexOf('>', nextClose);
      if (depth === 0) {
        closeStart = nextClose;
        closeEnd = gt === -1 ? len : gt + 1;
        break;
      }
      cursor = gt === -1 ? len : gt + 1;
    }

    if (closeStart === -1) {
      // Unclosed tag — keep the remainder verbatim as one node.
      nodes.push({ kind: 'element', raw: html.slice(lt), tag, attrs, inner: html.slice(openEnd), selfClosing: false });
      break;
    }

    nodes.push({
      kind: 'element',
      raw: html.slice(lt, closeEnd),
      tag,
      attrs,
      inner: html.slice(openEnd, closeStart),
      selfClosing: false,
    });
    i = closeEnd;
  }

  return nodes;
}

function getAttr(attrs: string, name: string): string {
  const m = new RegExp(`${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i').exec(attrs);
  return m ? (m[2] ?? m[3] ?? '') : '';
}

function parseStyle(style: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of style.split(';')) {
    const idx = part.indexOf(':');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim().toLowerCase();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = v;
  }
  return out;
}

function serializeStyle(obj: Record<string, string>): string {
  return Object.entries(obj).map(([k, v]) => `${k}: ${v};`).join(' ');
}

function mergeStyleAttr(attrs: string, extra: Record<string, string>): string {
  if (!Object.keys(extra).length) return attrs;
  const existing = parseStyle(getAttr(attrs, 'style'));
  const merged: Record<string, string> = { ...extra, ...existing }; // element's own values win
  const styleStr = serializeStyle(merged);
  if (/style\s*=\s*("[^"]*"|'[^']*')/i.test(attrs)) {
    return attrs.replace(/style\s*=\s*("[^"]*"|'[^']*')/i, `style="${styleStr.replace(/"/g, '&quot;')}"`);
  }
  return `${attrs} style="${styleStr.replace(/"/g, '&quot;')}"`;
}

// ===================== Block emitters =====================

const wpHtmlBlock = (raw: string) => `<!-- wp:html -->\n${raw.trim()}\n<!-- /wp:html -->`;
const wpParagraphBlock = (attrs: string, inner: string) =>
  `<!-- wp:paragraph -->\n<p${attrs}>${inner}</p>\n<!-- /wp:paragraph -->`;
const wpHeadingBlock = (level: number, attrs: string, inner: string) => {
  const withClass = /class\s*=\s*("[^"]*"|'[^']*')/i.test(attrs)
    ? attrs.replace(/class\s*=\s*"([^"]*)"/i, (_m, c) => `class="${c} wp-block-heading"`)
    : `${attrs} class="wp-block-heading"`;
  return `<!-- wp:heading {"level":${level}} -->\n<h${level}${withClass}>${inner}</h${level}>\n<!-- /wp:heading -->`;
};
const wpImageBlock = (raw: string) => `<!-- wp:image -->\n<figure class="wp-block-image">${raw}</figure>\n<!-- /wp:image -->`;

/** A list is "plain" when neither the list nor any item carries inline styling. */
function isPlainList(node: Extract<Node, { kind: 'element' }>): boolean {
  if (getAttr(node.attrs, 'style')) return false;
  if (/<li[^>]*style\s*=/i.test(node.inner)) return false;
  if (/<(div|table|figure|iframe|svg)\b/i.test(node.inner)) return false;
  return true;
}

function wpListBlock(node: Extract<Node, { kind: 'element' }>): string {
  const ordered = node.tag === 'ol';
  const items = scanNodes(node.inner)
    .filter(n => n.kind === 'element' && n.tag === 'li') as Extract<Node, { kind: 'element' }>[];
  if (!items.length) return wpHtmlBlock(node.raw);
  const inner = items
    .map(li => `<!-- wp:list-item -->\n<li${li.attrs}>${li.inner}</li>\n<!-- /wp:list-item -->`)
    .join('\n');
  const attr = ordered ? ' {"ordered":true}' : '';
  return `<!-- wp:list${attr} -->\n<${node.tag}${node.attrs} class="wp-block-list">\n${inner}\n</${node.tag}>\n<!-- /wp:list -->`;
}

const PROSE_CHILD_TAGS = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'br', 'ul', 'ol', 'blockquote']);
const LAYOUT_STYLE_KEYS = ['background', 'background-color', 'border', 'border-top', 'border-bottom', 'border-left', 'border-right', 'border-radius', 'padding', 'display', 'grid', 'flex', 'position', 'box-shadow', 'overflow', 'width', 'max-width', 'height'];

/**
 * A wrapper div that only holds prose. Safe to unwrap: its typography styles are
 * copied down onto each child so the rendered result is visually identical.
 */
function isProseContainer(node: Extract<Node, { kind: 'element' }>): boolean {
  if (node.tag !== 'div') return false;
  const style = parseStyle(getAttr(node.attrs, 'style'));
  for (const key of LAYOUT_STYLE_KEYS) {
    if (Object.keys(style).some(k => k === key || k.startsWith(key + '-'))) return false;
  }
  const children = scanNodes(node.inner);
  if (!children.length) return false;
  let elementCount = 0;
  let textCount = 0;
  for (const c of children) {
    if (c.kind === 'element') {
      if (!PROSE_CHILD_TAGS.has(c.tag)) return false;
      if (/<(div|table|figure|iframe|svg|style|script|img)\b/i.test(c.inner)) return false;
      elementCount++;
    } else if (c.kind === 'text' && c.raw.trim()) {
      textCount++;
    }
  }
  return elementCount + textCount >= 1;
}

function inheritableStyles(style: Record<string, string>): Record<string, string> {
  const keep = ['font-size', 'line-height', 'color', 'font-family', 'font-weight', 'text-align', 'letter-spacing'];
  const out: Record<string, string> = {};
  for (const k of keep) if (style[k]) out[k] = style[k];
  return out;
}

/** Splits raw text (possibly with blank lines) into paragraph blocks. */
function textToBlocks(raw: string, inherit: Record<string, string>): string[] {
  const pieces = raw.split(/\n\s*\n/).map(s => s.trim()).filter(Boolean);
  const styleAttr = Object.keys(inherit).length ? ` style="${serializeStyle(inherit)}"` : '';
  return pieces.map(p => wpParagraphBlock(styleAttr, p));
}

function nodeToBlocks(node: Node, inherit: Record<string, string>, depth: number): string[] {
  if (node.kind === 'comment') return [node.raw];
  if (node.kind === 'text') return textToBlocks(node.raw, inherit);

  const el = node;

  // Prose wrapper: unwrap one level, pushing typography down.
  if (depth < 2 && isProseContainer(el)) {
    const style = parseStyle(getAttr(el.attrs, 'style'));
    const nextInherit = { ...inherit, ...inheritableStyles(style) };
    const children = scanNodes(el.inner);
    const blocks: string[] = [];
    for (const c of children) blocks.push(...nodeToBlocks(c, nextInherit, depth + 1));
    return blocks.filter(Boolean);
  }

  const hMatch = /^h([1-6])$/.exec(el.tag);
  if (hMatch) {
    const level = parseInt(hMatch[1], 10);
    const attrs = mergeStyleAttr(el.attrs, inherit.color ? { color: inherit.color } : {});
    return [wpHeadingBlock(level, attrs, el.inner)];
  }

  if (el.tag === 'p') {
    if (!el.inner.trim()) return [];
    // A <p> wrapping only block-level markup must stay verbatim.
    if (/<(div|table|figure|iframe|style|script)\b/i.test(el.inner)) return [wpHtmlBlock(el.raw)];
    return [wpParagraphBlock(mergeStyleAttr(el.attrs, inherit), el.inner)];
  }

  if (el.tag === 'ul' || el.tag === 'ol') {
    return isPlainList(el) ? [wpListBlock(el)] : [wpHtmlBlock(el.raw)];
  }

  if (el.tag === 'img') return [wpImageBlock(el.raw)];

  // A container whose direct children are each a self-contained section
  // (recipe card, FAQ accordion, comparison panel): keep the wrapper as a
  // wp:group so the DOM is identical, but emit one block per section.
  if (depth < 3 && isSectionContainer(el)) {
    const inner = scanNodes(el.inner)
      .flatMap(c => nodeToBlocks(c, inherit, depth + 1))
      .filter(Boolean);
    if (inner.length >= 3) return [wpGroupBlock(el, inner)];
  }

  // Everything else (styled divs, tables, figures, iframes, style/script,
  // recipe card sections, TOC, FAQ, embeds) stays byte-identical in wp:html.
  return [wpHtmlBlock(el.raw)];
}

const SECTION_MIN_BYTES = 150;

/**
 * True when this element is a plain wrapper around 3+ substantial sibling
 * sections and holds no loose text of its own. Splitting it into a wp:group
 * keeps the rendered markup identical while making each section editable.
 */
function isSectionContainer(node: Extract<Node, { kind: 'element' }>): boolean {
  if (node.tag !== 'div' || node.selfClosing) return false;
  // Layout rows (flex/grid/table strips like the recipe times bar) must stay a
  // single block — re-wrapping them can disturb how their cells line up.
  if (/display\s*:\s*(flex|inline-flex|grid|inline-grid|table)/i.test(node.attrs)) return false;
  const children = scanNodes(node.inner);
  let sections = 0;
  for (const c of children) {
    if (c.kind === 'comment') continue;
    if (c.kind === 'text') {
      if (c.raw.trim()) return false; // loose text — unsafe to re-wrap
      continue;
    }
    if (c.tag === 'style' || c.tag === 'script') continue;
    // Void / metadata children (link, meta, br, hr) and tiny text-free nodes
    // ride along without disqualifying the container.
    if (c.raw.length < SECTION_MIN_BYTES) {
      if (VOID_TAGS.has(c.tag) || !/[^\s<>]/.test(c.inner.replace(/<[^>]+>/g, ''))) continue;
      return false;
    }
    sections++;

  }
  return sections >= 3;
}

/** Wraps the original div untouched — no extra classes, so theme CSS is unchanged. */
function wpGroupBlock(node: Extract<Node, { kind: 'element' }>, innerBlocks: string[]): string {
  return `<!-- wp:group -->\n<div${node.attrs}>\n${innerBlocks.join('\n\n')}\n</div>\n<!-- /wp:group -->`;
}



/** Removes a single wrapper element that contains the whole body. */
function unwrapFullBodyWrapper(html: string): { html: string; inherit: Record<string, string> } {
  let current = html.trim();
  let inherit: Record<string, string> = {};
  for (let pass = 0; pass < 3; pass++) {
    const nodes = scanNodes(current);
    const meaningful = nodes.filter(n => !(n.kind === 'text' && !n.raw.trim()));
    if (meaningful.length !== 1) break;
    const only = meaningful[0];
    if (only.kind !== 'element' || only.tag !== 'div' || only.selfClosing) break;
    const style = parseStyle(getAttr(only.attrs, 'style'));
    inherit = { ...inheritableStyles(style), ...inherit };
    current = only.inner.trim();
  }
  return { html: current, inherit };
}

/**
 * Removes our marker, all Gutenberg block comments, and the `wp-block-group`
 * class an earlier version of the converter injected, so the content can be
 * re-parsed back to its original markup.
 */
export function stripBlockComments(html: string): string {
  return html
    .split(MARKER).join('')
    .replace(/<!--\s*\/?wp:[\s\S]*?-->/g, '')
    .replace(/class\s*=\s*"([^"]*)"/gi, (m, cls: string) => {
      const kept = cls.split(/\s+/).filter(c => c && c !== 'wp-block-group');
      if (kept.length === cls.split(/\s+/).filter(Boolean).length) return m;
      return kept.length ? `class="${kept.join(' ')}"` : '';
    })
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}



export function blockifyContent(rawContent: string): { content: string; blockCount: number } {
  const { html, inherit } = unwrapFullBodyWrapper(rawContent);
  const nodes = scanNodes(html);
  const blocks: string[] = [];
  for (const n of nodes) blocks.push(...nodeToBlocks(n, inherit, 0));
  const clean = blocks.filter(b => b && b.trim());
  const content = `${MARKER}\n${clean.join('\n\n')}`;
  // Count every emitted block, including sections nested inside wp:group.
  const blockCount = (content.match(/<!--\s*wp:/g) || []).length;
  return { content, blockCount };
}

// ===================== Safety guard =====================

function visibleText(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function imgSrcs(html: string): string[] {
  return (html.match(/<img[^>]+>/gi) || [])
    .map(t => getAttr(t, 'src'))
    .filter(Boolean)
    .sort();
}

export function countTopLevelBlocks(html: string): number {
  const m = html.match(/<!--\s*wp:/g);
  return m ? m.length : 1;
}

/** Throws when the conversion would change what a visitor sees. */
export function assertLossless(before: string, after: string) {
  const a = visibleText(before);
  const b = visibleText(after);
  if (a !== b) {
    const at = a.length, bt = b.length;
    throw new Error(`text mismatch after blockify (before=${at} chars, after=${bt} chars)`);
  }
  const ia = imgSrcs(before).join('|');
  const ib = imgSrcs(after).join('|');
  if (ia !== ib) throw new Error('image set changed after blockify');
  const styleCountBefore = (before.match(/<style\b/gi) || []).length;
  const styleCountAfter = (after.match(/<style\b/gi) || []).length;
  if (styleCountBefore !== styleCountAfter) throw new Error('style tag count changed after blockify');
}

