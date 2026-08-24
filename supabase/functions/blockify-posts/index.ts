// blockify-posts
// Converts existing WordPress posts whose body is ONE giant HTML string into
// paragraph-level Gutenberg blocks so Mediavine (and any in-content ad injector)
// finds many valid top-level ad slots.
//
// Zero layout change: every tag keeps its classes and inline styles. The only
// structural change is (a) unwrapping a single full-body wrapper <div> and
// (b) surrounding each top-level node with Gutenberg block comments.
//
// Supports dry_run (report only, nothing written) and is idempotent.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void };

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
};

const BUILD_TAG = 'blockify-v1';
const MARKER = '<!-- BLOCKIFIED-V1 -->';
const PER_PAGE = 20;
const MAX_RUN_MS = 100_000;

const VOID_TAGS = new Set(['img', 'br', 'hr', 'input', 'meta', 'link', 'source', 'area', 'col', 'embed', 'track', 'wbr']);
const RAW_TEXT_TAGS = new Set(['script', 'style']);

const supabase = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
);

function normalizeWpUrl(raw: string): string {
  let u = (raw || '').trim();
  if (!u.startsWith('http://') && !u.startsWith('https://')) u = 'https://' + u;
  if (!u.endsWith('/')) u += '/';
  return u;
}

async function fetchWithRetry(url: string, init: RequestInit, retries = 2): Promise<Response> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const resp = await fetch(url, init);
      if (resp.status >= 500 && attempt < retries) {
        await new Promise(r => setTimeout(r, 2500));
        continue;
      }
      return resp;
    } catch (e) {
      lastErr = e;
      if (attempt < retries) await new Promise(r => setTimeout(r, 2500));
    }
  }
  throw lastErr ?? new Error('fetch failed');
}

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
  for (const c of children) {
    if (c.kind === 'element') {
      if (!PROSE_CHILD_TAGS.has(c.tag)) return false;
      if (/<(div|table|figure|iframe|svg|style|script|img)\b/i.test(c.inner)) return false;
      elementCount++;
    }
  }
  return elementCount >= 1;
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

  // Everything else (styled divs, tables, figures, iframes, style/script,
  // recipe card sections, TOC, FAQ, embeds) stays byte-identical in wp:html.
  return [wpHtmlBlock(el.raw)];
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

export function blockifyContent(rawContent: string): { content: string; blockCount: number } {
  const { html, inherit } = unwrapFullBodyWrapper(rawContent);
  const nodes = scanNodes(html);
  const blocks: string[] = [];
  for (const n of nodes) blocks.push(...nodeToBlocks(n, inherit, 0));
  const clean = blocks.filter(b => b && b.trim());
  return { content: `${MARKER}\n${clean.join('\n\n')}`, blockCount: clean.length };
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

function countTopLevelBlocks(html: string): number {
  const m = html.match(/<!--\s*wp:/g);
  return m ? m.length : 1;
}

/** Throws when the conversion would change what a visitor sees. */
function assertLossless(before: string, after: string) {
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

// ===================== Job runner =====================

async function setActivity(jobId: string, line: string) {
  await supabase.from('blockify_jobs').update({ current_activity: line }).eq('id', jobId);
}

async function processBatch(jobId: string) {
  const { data: job, error: jobErr } = await supabase
    .from('blockify_jobs').select('*').eq('id', jobId).maybeSingle();
  if (jobErr || !job) throw new Error(`job not found: ${jobErr?.message}`);
  if (job.status === 'completed' || job.status === 'cancelled') return;

  const { data: site } = await supabase
    .from('wordpress_sites').select('*').eq('id', job.site_id).maybeSingle();
  if (!site) throw new Error('site not found');

  const wpUrl = normalizeWpUrl(site.site_url);
  const credentials = btoa(`${site.username}:${site.application_password}`);
  const authHeaders = { 'Authorization': `Basic ${credentials}` };

  await supabase.from('blockify_jobs').update({ status: 'running' }).eq('id', jobId);

  const start = Date.now();
  let page = job.current_page || 1;
  let processed = job.processed_count || 0;
  let converted = job.converted_count || 0;
  let skipped = job.skipped_count || 0;
  let failed = job.failed_count || 0;
  let blocksBefore = Number(job.blocks_before || 0);
  let blocksAfter = Number(job.blocks_after || 0);
  let total = job.total_count || 0;
  const dryRun = !!job.dry_run;
  const failedPosts: unknown[] = Array.isArray(job.failed_posts) ? [...job.failed_posts] : [];

  const finish = async (status: 'completed' | 'running') => {
    await supabase.from('blockify_jobs').update({
      status,
      processed_count: processed, converted_count: converted, skipped_count: skipped,
      failed_count: failed, blocks_before: blocksBefore, blocks_after: blocksAfter,
      current_page: page, failed_posts: failedPosts.slice(-200),
      current_activity: status === 'completed'
        ? `${dryRun ? 'Preview' : 'Conversion'} finished — ${converted} ${dryRun ? 'would be converted' : 'converted'}, ${skipped} skipped, ${failed} failed`
        : job.current_activity,
    }).eq('id', jobId);
  };

  if (!total) {
    const headResp = await fetchWithRetry(`${wpUrl}wp-json/wp/v2/posts?per_page=1&_fields=id&status=publish,draft,future,private`, { headers: authHeaders });
    total = parseInt(headResp.headers.get('X-WP-Total') || '0', 10);
    await supabase.from('blockify_jobs').update({ total_count: total }).eq('id', jobId);
  }

  while (Date.now() - start < MAX_RUN_MS) {
    await setActivity(jobId, `Fetching posts page ${page} (${processed}/${total} processed)…`);

    const listUrl = `${wpUrl}wp-json/wp/v2/posts?per_page=${PER_PAGE}&page=${page}&context=edit&status=publish,draft,future,private&_fields=id,link,title,content`;
    const listResp = await fetchWithRetry(listUrl, { headers: authHeaders });

    if (!listResp.ok) {
      if (listResp.status === 400) { await finish('completed'); return; }
      const body = (await listResp.text().catch(() => '')).slice(0, 500);
      throw new Error(`list posts failed: ${listResp.status} ${body}`);
    }

    const posts: any[] = await listResp.json();
    if (!posts.length) { await finish('completed'); return; }

    for (const post of posts) {
      processed++;
      const slug = (post.link || '').replace(/\/$/, '').split('/').pop() || String(post.id);
      try {
        const raw: string = post?.content?.raw ?? post?.content?.rendered ?? '';
        if (!raw.trim()) { skipped++; continue; }
        if (raw.includes(MARKER) || /^\s*<!--\s*wp:/.test(raw)) { skipped++; continue; }

        const before = countTopLevelBlocks(raw);
        const { content, blockCount } = blockifyContent(raw);
        assertLossless(raw, content);

        if (blockCount <= before) { skipped++; continue; }

        blocksBefore += before;
        blocksAfter += blockCount;

        await setActivity(jobId, `${dryRun ? 'Preview' : 'Converting'}: ${slug} — ${before} → ${blockCount} blocks (${processed}/${total})`);

        if (!dryRun) {
          const putResp = await fetchWithRetry(`${wpUrl}wp-json/wp/v2/posts/${post.id}`, {
            method: 'POST',
            headers: { ...authHeaders, 'Content-Type': 'application/json' },
            body: JSON.stringify({ content }),
          });
          if (!putResp.ok) {
            const body = (await putResp.text().catch(() => '')).slice(0, 300);
            throw new Error(`update failed: ${putResp.status} ${body}`);
          }
          await supabase.from('posts')
            .update({ content })
            .eq('site_id', job.site_id)
            .eq('wordpress_post_id', post.id);
        }

        converted++;
      } catch (e) {
        failed++;
        failedPosts.push({ post_id: post.id, slug, error: e instanceof Error ? e.message : String(e) });
        console.error(`blockify failed for post ${post.id} (${slug}):`, e);
      }
    }

    page++;
    await finish('running');

    if (posts.length < PER_PAGE) { await finish('completed'); return; }
  }

  // Self-continue before the runtime limit.
  await supabase.from('blockify_jobs').update({ status: 'running' }).eq('id', jobId);
  const url = `${Deno.env.get('SUPABASE_URL')}/functions/v1/blockify-posts`;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  EdgeRuntime.waitUntil(
    fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'apikey': serviceKey,
        'Authorization': `Bearer ${serviceKey}`,
      },
      body: JSON.stringify({ job_id: jobId, _continue: true }),
    }).catch(e => console.error('self-continue failed:', e))
  );
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const body = await req.json().catch(() => ({}));
    const isContinue = !!body?._continue;
    let jobId: string | undefined = body?.job_id;
    const siteId: string | undefined = body?.site_id;
    const dryRun = !!body?.dry_run;

    let userId: string | null = null;

    if (!isContinue) {
      // Real auth guard: caller must present a valid user JWT.
      const authHeader = req.headers.get('Authorization') || '';
      const token = authHeader.replace(/^Bearer\s+/i, '');
      if (!token) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      const { data: userData, error: userErr } = await supabase.auth.getUser(token);
      if (userErr || !userData?.user) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      userId = userData.user.id;
    }

    if (!jobId) {
      if (!siteId || !userId) {
        return new Response(JSON.stringify({ error: 'site_id required' }), {
          status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      const { data: existing } = await supabase.from('blockify_jobs')
        .select('id').eq('site_id', siteId).in('status', ['pending', 'running'])
        .limit(1).maybeSingle();
      if (existing) {
        jobId = existing.id;
      } else {
        const { data: created, error } = await supabase.from('blockify_jobs').insert({
          user_id: userId, site_id: siteId, dry_run: dryRun, status: 'pending',
          current_activity: dryRun ? 'Starting preview…' : 'Starting conversion…',
        }).select('id').single();
        if (error) throw error;
        jobId = created.id;
      }
    }

    const runId = jobId;
    EdgeRuntime.waitUntil(processBatch(runId).catch(async (e) => {
      console.error(`blockify error [${BUILD_TAG}]:`, e);
      await supabase.from('blockify_jobs').update({
        status: 'failed', error: e instanceof Error ? e.message : String(e),
      }).eq('id', runId);
    }));

    return new Response(JSON.stringify({ job_id: runId, started: true, build: BUILD_TAG }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
