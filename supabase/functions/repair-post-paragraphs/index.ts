import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

// ---- Same abbreviation-aware sentence scanner as generate-post ----
const ABBREVIATIONS = new Set([
  'mr', 'mrs', 'ms', 'dr', 'prof', 'sr', 'jr', 'st', 'rev', 'hon',
  'gen', 'sgt', 'lt', 'col', 'capt', 'gov', 'sen', 'rep', 'pres',
  'eg', 'ie', 'etc', 'vs', 'approx', 'est', 'inc', 'ltd', 'co',
  'corp', 'dept', 'univ', 'ave', 'blvd', 'rd', 'ft', 'lbs', 'al',
  'jan', 'feb', 'mar', 'apr', 'jun', 'jul', 'aug', 'sept', 'sep',
  'oct', 'nov', 'dec', 'mon', 'tue', 'tues', 'wed', 'thu', 'thur',
  'thurs', 'fri', 'sat', 'sun', 'u.s', 'u.k', 'a.m', 'p.m', 'ph.d',
  // abbreviations that typically precede a number ("Vol. 53", "No. 7")
  'vol', 'vols', 'no', 'nos', 'pp', 'ch', 'chap', 'fig', 'figs',
  'sec', 'secs', 'art', 'para', 'ed', 'eds', 'ver', 'ep', 'eps',
]);

function sentenceParts(text: string): string[] {
  const parts: string[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch !== '.' && ch !== '!' && ch !== '?') continue;
    let end = i;
    while (end + 1 < text.length && '.!?'.includes(text[end + 1])) end++;
    if (end + 1 < text.length && '"\')]”’'.includes(text[end + 1])) end++;
    if (ch === '.') {
      const before = text.slice(start, i);
      const token = (before.match(/([A-Za-z][A-Za-z.]*)$/)?.[1] || '').toLowerCase().replace(/\.$/, '');
      if (token.length === 1 || ABBREVIATIONS.has(token)) { i = end; continue; }
    }
    const rest = text.slice(end + 1);
    const nextChar = rest.replace(/^\s+/, '')[0];
    const hadSpace = /^\s/.test(rest) || rest.length === 0;
    // A digit never opens a new sentence: "Vol. 53", "$1. 5 million", "p. 14".
    if (rest.trim().length > 0 && (!hadSpace || !nextChar || !/[A-Z"'“‘(]/.test(nextChar))) {

      i = end;
      continue;
    }
    const piece = text.slice(start, end + 1).trim();
    if (piece) parts.push(piece);
    start = end + 1;
    i = end;
  }
  const tail = text.slice(start).trim();
  if (tail) parts.push(tail);
  return parts;
}

/** Splits one paragraph's text into 3-sentence chunks with orphan balancing. */
function chunkSentences(text: string): string[] {
  const sentences = sentenceParts(text);
  if (sentences.length < 4) return [text];
  const out: string[] = [];
  for (let i = 0; i < sentences.length; i += 3) {
    out.push(sentences.slice(i, i + 3).join(' ').trim());
  }
  // Balance a trailing one-sentence orphan.
  if (out.length >= 2) {
    const last = sentenceParts(out[out.length - 1]);
    if (last.length === 1) {
      const prev = sentenceParts(out[out.length - 2]);
      if (prev.length <= 2) {
        out[out.length - 2] = [...prev, ...last].join(' ');
        out.pop();
      } else if (prev.length === 3) {
        const moved = prev.pop()!;
        out[out.length - 2] = prev.join(' ');
        out[out.length - 1] = [moved, ...last].join(' ');
      }
    }
  }
  return out;
}

const PARA_RE = /<!--\s*wp:paragraph\s*-->\s*<p([^>]*)>([\s\S]*?)<\/p>\s*<!--\s*\/wp:paragraph\s*-->/g;

/**
 * Rejoin paragraphs that an earlier build split in the middle of a number
 * ("...Vol." + "53, remains...", "...a $1." + "5 million Bentley...").
 * Wording is never changed. FAQ list markers ("2. How did...") are left alone.
 */
function mergeWronglySplit(content: string): { content: string; merged: number } {
  let merged = 0;
  const blocks: { whole: string; attrs: string; inner: string; index: number; length: number }[] = [];
  let m: RegExpExecArray | null;
  const re = new RegExp(PARA_RE.source, 'g');
  while ((m = re.exec(content))) {
    blocks.push({ whole: m[0], attrs: m[1] || '', inner: m[2] || '', index: m.index, length: m[0].length });
  }
  // Walk backwards so earlier indices stay valid while splicing text.
  for (let i = blocks.length - 1; i >= 1; i--) {
    const prev = blocks[i - 1];
    const cur = blocks[i];
    // Only adjacent blocks (whitespace between them, nothing else).
    const between = content.slice(prev.index + prev.length, cur.index);
    if (between.trim() !== '') continue;
    if (/<(div|table|figure|iframe|img|ul|ol|h[1-6]|style|script)\b/i.test(prev.inner + cur.inner)) continue;

    const prevText = prev.inner.trim();
    const curText = cur.inner.trim();
    // Current block must continue a broken number, not be a numbered list item.
    const digitStart = curText.match(/^(\d+)([^\d.)\]]|$)/);
    if (!digitStart) continue;
    if (!/\.$/.test(prevText)) continue;
    const tailToken = prevText.slice(0, -1).match(/([A-Za-z][A-Za-z.]*|\d+)$/)?.[1] || '';
    const isNumberTail = /^\d+$/.test(tailToken);
    const isAbbrevTail = ABBREVIATIONS.has(tailToken.toLowerCase().replace(/\.$/, ''));
    if (!isNumberTail && !isAbbrevTail) continue;

    const joinedInner = isNumberTail ? `${prevText}${curText}` : `${prevText} ${curText}`;
    const replacement = `<!-- wp:paragraph -->\n<p${prev.attrs}>${joinedInner}</p>\n<!-- /wp:paragraph -->`;
    content = content.slice(0, prev.index) + replacement + content.slice(cur.index + cur.length);
    merged++;
  }
  return { content, merged };
}

export function repairParagraphs(content: string): { content: string; added: number } {
  let added = 0;
  const mergedResult = mergeWronglySplit(content);
  added += mergedResult.merged;
  const out = mergedResult.content.replace(PARA_RE, (whole, attrs: string, inner: string) => {
    // Only plain prose paragraphs (no nested markup) are re-split.
    if (/<(div|table|figure|iframe|img|ul|ol|h[1-6]|style|script)\b/i.test(inner)) return whole;
    const chunks = chunkSentences(inner.trim());
    if (chunks.length < 2) return whole;
    added += chunks.length - 1;
    return chunks
      .map(c => `<!-- wp:paragraph -->\n<p${attrs}>${c}</p>\n<!-- /wp:paragraph -->`)
      .join('\n\n');
  });
  return { content: out, added };

}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });

  const authHeader = req.headers.get('Authorization') || '';
  const token = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  const serviceKeyEnv = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!token) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  }
  if (token !== serviceKeyEnv) {
    const authClient = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!);
    const { data, error } = await authClient.auth.getUser(token);
    if (error || !data?.user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }
  }

  try {
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const body = await req.json().catch(() => ({}));
    const postIds: string[] = Array.isArray(body.postIds) ? body.postIds : [];
    const dryRun = body.dryRun === true;
    if (!postIds.length) {
      return new Response(JSON.stringify({ error: 'Missing postIds' }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    const { data: posts, error } = await supabase
      .from('posts')
      .select('id, title, content, site_id, wordpress_post_id')
      .in('id', postIds);
    if (error || !posts?.length) {
      return new Response(JSON.stringify({ error: 'No posts found' }), { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    const results: unknown[] = [];
    const siteCache = new Map<string, { base: string; creds: string }>();

    for (const post of posts) {
      const { content, added } = repairParagraphs(post.content || '');
      if (added === 0) {
        results.push({ id: post.id, title: post.title, added: 0, wp: 'skipped (already split)' });
        continue;
      }
      if (dryRun) {
        results.push({ id: post.id, title: post.title, added, wp: 'dry-run' });
        continue;
      }
      await supabase.from('posts').update({ content }).eq('id', post.id);

      let wpStatus = 'no wordpress_post_id';
      if (post.wordpress_post_id && post.site_id) {
        let site = siteCache.get(post.site_id);
        if (!site) {
          const { data: s } = await supabase.from('wordpress_sites').select('*').eq('id', post.site_id).single();
          if (s) {
            let url = String(s.site_url).trim();
            if (!/^https?:\/\//.test(url)) url = 'https://' + url;
            if (!url.endsWith('/')) url += '/';
            site = { base: `${url}wp-json/wp/v2/posts`, creds: btoa(`${s.username}:${s.application_password}`) };
            siteCache.set(post.site_id, site);
          }
        }
        if (site) {
          // Only the content is patched — status, author, images and dates stay as-is.
          const resp = await fetch(`${site.base}/${post.wordpress_post_id}`, {
            method: 'POST',
            headers: { 'Authorization': `Basic ${site.creds}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ content }),
          });
          if (resp.ok) {
            const j = await resp.json().catch(() => ({}));
            wpStatus = `HTTP ${resp.status} ${(j as any)?.link || ''} (${(j as any)?.status || ''})`;
          } else {
            wpStatus = `HTTP ${resp.status}: ${(await resp.text()).slice(0, 200)}`;
          }
        }
      }
      results.push({ id: post.id, title: post.title, added, wp: wpStatus });
    }

    return new Response(JSON.stringify({ success: true, results }, null, 2), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
