import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
};

function stripAsterisksGlobal(s: string | null | undefined): string {
  if (!s) return s || '';
  return s
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/\*/g, '');
}

// ----- Joke HTML normalizer (kept in sync with generate-post renderJokesHtml) -----

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function decodeHtml(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&rsquo;/g, '\u2019')
    .replace(/&lsquo;/g, '\u2018')
    .replace(/&rdquo;/g, '\u201D')
    .replace(/&ldquo;/g, '\u201C')
    .replace(/&hellip;/g, '\u2026');
}

function stripTags(s: string): string {
  return s.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
}

type JokeItem = { setup: string; punchline?: string };

function splitJoke(text: string): JokeItem {
  const t = text.trim();
  // Question/answer style: take through first "?" as setup, rest as punchline.
  const qIdx = t.indexOf('?');
  if (qIdx > 0 && qIdx < t.length - 2) {
    const setup = t.slice(0, qIdx + 1).trim();
    const punchline = t.slice(qIdx + 1).trim();
    if (setup && punchline) return { setup, punchline };
  }
  // Knock knock / multi-sentence: try splitting on last sentence boundary
  const m = t.match(/^(.*[\.\?\!])\s+([^\.\?\!]+[\.\?\!]?)$/);
  if (m && m[1].length > 8 && m[2].length > 4) {
    return { setup: m[1].trim(), punchline: m[2].trim() };
  }
  // Fallback: can't reliably split — show the whole joke, no hidden punchline.
  return { setup: t };
}

function extractJokesFromHtml(html: string): { topic: string; jokes: JokeItem[]; fontFamily?: string } | null {
  if (!/jf-jokes-container|jf-card/.test(html)) return null;
  const jokes: JokeItem[] = [];
  // Capture font from container if present
  let fontFamily: string | undefined;
  const containerFontMatch = html.match(/<div[^>]*class="jf-jokes-container"[^>]*data-jf-font="([^"]+)"/);
  if (containerFontMatch) fontFamily = decodeHtml(containerFontMatch[1]);
  // Split into individual cards first (tolerant of nested divs inside jf-body).
  const cardRegex = /<article[^>]*class="jf-card"[^>]*data-jf-key="([^"]+)"[^>]*>([\s\S]*?)<\/article>/g;
  const bodyOpenRegex = /<div[^>]*class="jf-body"[^>]*>/;
  let topicSlug = 'jokes';
  let m: RegExpExecArray | null;
  while ((m = cardRegex.exec(html)) !== null) {
    const key = m[1];
    const dash = key.lastIndexOf('-');
    if (dash > 0) topicSlug = key.slice(0, dash);
    const cardInner = m[2];
    const bodyOpen = cardInner.match(bodyOpenRegex);
    if (!bodyOpen) continue;
    let body = cardInner.slice((bodyOpen.index || 0) + bodyOpen[0].length);
    body = body.replace(/<\/div>\s*$/, '');
    const punchMatch = body.match(/data-jf-punchline[^>]*>([\s\S]*?)<\/div>/);
    const cleaned = body
      .replace(/<div[^>]*data-jf-punchline[\s\S]*?<\/div>/g, '')
      .replace(/<(?:p|div)[^>]*>\s*<button[^>]*data-jf-reveal[\s\S]*?<\/(?:p|div)>/g, '');
    const setupMatch = cleaned.match(/<(?:p|div)[^>]*>([\s\S]*?)<\/(?:p|div)>/);
    if (setupMatch && punchMatch) {
      const setup = decodeHtml(stripTags(setupMatch[1]));
      const punchline = decodeHtml(stripTags(punchMatch[1]));
      // Self-heal: setup was placeholder, real joke buried in punchline div
      if (/^click to reveal the punchline\.?$/i.test(setup.trim()) && punchline) {
        jokes.push(splitJoke(punchline));
      } else if (setup) {
        // Drop punchline if it duplicates the setup (one-liner mis-rendered)
        const samePunch = punchline && punchline.trim().toLowerCase() === setup.trim().toLowerCase();
        jokes.push(punchline && !samePunch ? { setup, punchline } : { setup });
      }
      continue;
    }
    if (setupMatch) {
      const text = decodeHtml(stripTags(setupMatch[1]));
      if (text) jokes.push(splitJoke(text));
    }
  }
  if (!jokes.length) return null;
  return { topic: topicSlug, jokes, fontFamily };
}

function renderJokesHtml(slugInput: string, jokes: JokeItem[], fontFamily?: string): string {
  const slug = (slugInput || 'joke').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'joke';
  const UP_PATH = 'M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9A2 2 0 0 0 19.72 9H14zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3';
  const DN_PATH = 'M10 15v4a3 3 0 0 0 3 3l4-9V2H5.72a2 2 0 0 0-2 1.7l-1.38 9A2 2 0 0 0 4.28 15H10z';
  const font = ((fontFamily || '').trim()) || 'Delius';
  const fontStack = `'${font}', -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif`;
  const fontLink = `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=${encodeURIComponent(font)}:wght@400;600;700&display=swap">`;

  const ACCENTS = ['#2D7FF9', '#F47C7C', '#F5A623'];
  function pickAccent(k: string): string {
    let h = 2166136261;
    for (let i = 0; i < k.length; i++) { h ^= k.charCodeAt(i); h = Math.imul(h, 16777619); }
    return ACCENTS[Math.abs(h) % ACCENTS.length];
  }

  const cards = jokes.map((j, idx) => {
    const setupSafe = escapeHtml(j.setup);
    const rawPunch = (j.punchline || '').trim();
    const hasPunch = !!rawPunch && rawPunch.toLowerCase() !== j.setup.trim().toLowerCase();
    const punchSafe = escapeHtml(rawPunch);
    const accent = pickAccent(`${slug}-${idx}`);
    const body = hasPunch
      ? `<div style="margin:0 0 14px 0;font-size:1.05rem;line-height:1.5;color:#111827;">${setupSafe}</div><div><button type="button" data-jf-reveal style="background:#2D7FF9;color:#ffffff;border:0;padding:10px 18px;border-radius:4px;font-weight:700;font-size:0.85rem;letter-spacing:0.5px;text-transform:uppercase;cursor:pointer;font-family:inherit;">Reveal Punchline</button></div><div data-jf-punchline hidden style="margin-top:8px;background:#EAF2FE;color:#2D7FF9;padding:12px 16px;border-radius:6px;font-size:1rem;line-height:1.5;">${punchSafe}</div>`
      : `<div style="margin:0;font-size:1.05rem;line-height:1.5;color:#111827;">${setupSafe}</div>`;
    return `<article class="jf-card" data-jf-key="${slug}-${idx}" style="display:flex;background:#ffffff;border:0;border-left:4px solid ${accent};border-radius:8px;padding:18px 24px 18px 20px;margin:0 0 16px 0;box-shadow:0 10px 28px -4px rgba(15,23,42,0.22), 0 4px 10px -2px rgba(15,23,42,0.14);font-family:${fontStack};"><div class="jf-vote" style="display:flex;flex-direction:column;align-items:center;width:36px;flex-shrink:0;margin-right:14px;gap:0;padding-top:0;"><button type="button" data-jf-vote="up" aria-label="Upvote" style="background:none;border:0;padding:0;margin:0;cursor:pointer;line-height:0;"><svg width="22" height="22" viewBox="0 0 24 24" fill="#2D7FF9" aria-hidden="true"><path fill="#2D7FF9" d="${UP_PATH}"/></svg></button><span data-jf-score style="font-weight:700;font-size:0.95rem;color:#2D7FF9;line-height:1;margin:2px 0;display:block;">0</span><button type="button" data-jf-vote="down" aria-label="Downvote" style="background:none;border:0;padding:0;margin:0;cursor:pointer;line-height:0;"><svg width="22" height="22" viewBox="0 0 24 24" fill="#F47C7C" aria-hidden="true"><path fill="#F47C7C" d="${DN_PATH}"/></svg></button></div><div class="jf-body" style="flex:1;min-width:0;padding-top:2px;">${body}</div></article>`;
  }).join('');

  const styleBlock = `<style>
    .jf-jokes-container{background:transparent !important;}
    .jf-jokes-container .jf-card{background:#ffffff !important;border-top:0 !important;border-right:0 !important;border-bottom:0 !important;border-radius:8px !important;box-shadow:0 10px 28px -4px rgba(15,23,42,0.22), 0 4px 10px -2px rgba(15,23,42,0.14) !important;}
    .jf-jokes-container .jf-card svg{display:inline-block;}
    .jf-jokes-container .jf-vote button{background:transparent !important;border:0 !important;padding:0 !important;}
    .jf-jokes-container .jf-vote br{display:none !important;}
    .jf-jokes-container .jf-body br{display:none !important;}
    .jf-jokes-container .jf-body p{margin:0 0 8px 0 !important;}
    .jf-jokes-container [data-jf-score]{color:#2D7FF9 !important;}
  </style>`;

  const script = `<script>(function(){
    var ls=window.localStorage;
    var UP='#2D7FF9',DN='#F47C7C',UP_DIM='#9DC4FB',DN_DIM='#FBC4C4';
    function seed(s){var h=2166136261;for(var i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619);}return Math.abs(h)%26;}
    function setFill(btn,color){var s=btn.querySelector('svg');if(s){s.setAttribute('fill',color);var p=s.querySelector('path');if(p)p.setAttribute('fill',color);}}
    document.querySelectorAll('.jf-card').forEach(function(card){
      var key='jf-'+(card.getAttribute('data-jf-key')||'');
      var baseStr=ls.getItem(key+'-base');
      var base=baseStr!==null?parseInt(baseStr,10):seed(key);
      if(baseStr===null)ls.setItem(key+'-base',base);
      var vote=ls.getItem(key+'-vote');
      var scoreEl=card.querySelector('[data-jf-score]');
      var btnUp=card.querySelector('[data-jf-vote="up"]');
      var btnDn=card.querySelector('[data-jf-vote="down"]');
      function paint(){
        var delta=vote==='up'?1:vote==='down'?-1:0;
        if(scoreEl)scoreEl.textContent=base+delta;
        if(btnUp)setFill(btnUp,vote==='down'?UP_DIM:UP);
        if(btnDn)setFill(btnDn,vote==='up'?DN_DIM:DN);
      }
      paint();
      function set(v){vote=(vote===v?null:v);if(vote)ls.setItem(key+'-vote',vote);else ls.removeItem(key+'-vote');paint();}
      if(btnUp)btnUp.addEventListener('click',function(){set('up');});
      if(btnDn)btnDn.addEventListener('click',function(){set('down');});
      var reveal=card.querySelector('[data-jf-reveal]');
      var punch=card.querySelector('[data-jf-punchline]');
      if(reveal){if(punch){reveal.addEventListener('click',function(){punch.hidden=false;reveal.style.display='none';});}}
    });
  })();</script>`;

  const fontAttr = font ? ` data-jf-font="${escapeHtml(font)}"` : '';
  return `${fontLink}${styleBlock}<div class="jf-jokes-container"${fontAttr} style="max-width:760px;margin:0 auto;padding:24px 16px;font-family:${fontStack};">${cards}</div>${script}`;
}

function maybeRewriteJokeContent(content: string | null | undefined, fontOverride?: string): string {
  if (!content) return content || '';
  const extracted = extractJokesFromHtml(content);
  if (!extracted) return content;
  const font = (fontOverride && fontOverride.trim()) || extracted.fontFamily;
  return renderJokesHtml(extracted.topic, extracted.jokes, font);
}

// Repair recipe Notes blocks where the saved HTML literally contains
// "[object Object]" because the old generate-post code stringified an object.
function formatNotesValue(n: any): string {
  if (n == null || n === '') return '';
  if (typeof n === 'string') {
    const s = n.trim();
    if ((s.startsWith('{') && s.endsWith('}')) || (s.startsWith('[') && s.endsWith(']'))) {
      try { return formatNotesValue(JSON.parse(s)); } catch { /* fall through */ }
    }
    return s;
  }
  const extract = (item: any): string => {
    if (item == null) return '';
    if (typeof item === 'string') return item.trim();
    if (typeof item === 'object') {
      const t = item.text || item.note || item.content || item.description || item.value || item.tip;
      if (typeof t === 'string') return t.trim();
      const title = typeof item.title === 'string' ? item.title.trim() : '';
      if (title && typeof t === 'string') return `<strong>${title}:</strong> ${t}`;
      if (title) return title;
      try { return JSON.stringify(item); } catch { return ''; }
    }
    return String(item);
  };
  const renderList = (arr: any[]): string => {
    const items = arr.map(extract).filter(Boolean);
    if (!items.length) return '';
    return `<ul style="margin:0;padding-left:20px;">${items.map(i => `<li style="margin-bottom:6px;">${i}</li>`).join('')}</ul>`;
  };
  if (Array.isArray(n)) return renderList(n);
  if (typeof n === 'object') {
    const labelMap: Record<string, string> = {
      tips: 'Tips', tip: 'Tips',
      substitutions: 'Substitutions', substitution: 'Substitutions', substitutes: 'Substitutions',
      variations: 'Variations', variation: 'Variations',
      storage: 'Storage', storing: 'Storage',
      serving: 'Serving', servingsuggestions: 'Serving Suggestions',
      makeahead: 'Make Ahead',
      notes: 'Notes', note: 'Notes',
      warnings: 'Warnings', warning: 'Warnings',
    };
    const titleCase = (k: string) => k.replace(/[_-]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
    const parts: string[] = [];
    for (const [key, val] of Object.entries(n)) {
      if (val == null || val === '') continue;
      const norm = key.toLowerCase().replace(/[^a-z]/g, '');
      const label = labelMap[norm] || titleCase(key);
      if (Array.isArray(val)) {
        const list = renderList(val);
        if (list) parts.push(`<p style="margin:0 0 6px 0;"><strong>${label}</strong></p>${list}`);
      } else if (typeof val === 'string') {
        const s = val.trim();
        if (s) parts.push(`<p style="margin:0 0 8px 0;"><strong>${label}:</strong> ${s}</p>`);
      } else {
        const s = extract(val);
        if (s) parts.push(`<p style="margin:0 0 8px 0;"><strong>${label}:</strong> ${s}</p>`);
      }
    }
    if (parts.length) return parts.join('');
    return extract(n);
  }
  return String(n);
}

function repairRecipeNotes(content: string | null | undefined): string {
  if (!content) return content || '';
  const FALLBACK = 'For best results, read through the recipe before starting and adjust seasoning, cook time, or chilling time as needed.';
  let out = content.replace(
    /(<div class="wprm-recipe-notes"[^>]*>)([\s\S]*?)(<\/div>)/g,
    (_m, open, inner, close) => {
      const trimmed = inner.trim();
      // Handle stringified JSON notes (e.g. {"tips":[...],"substitutions":[...]}).
      if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
        try {
          const formatted = formatNotesValue(JSON.parse(trimmed));
          if (formatted) return `${open}${formatted}${close}`;
        } catch { /* fall through */ }
      }
      if (inner.includes('[object Object]')) return `${open}${FALLBACK}${close}`;
      return `${open}${inner}${close}`;
    }
  );
  // Safety net: any remaining stray "[object Object]" anywhere becomes empty.
  out = out.replace(/\[object Object\]/g, '');
  return out;
}

// ---------------------------------------------------------------------------

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  const authHeader = req.headers.get('Authorization');
  if (!authHeader || !authHeader.toLowerCase().startsWith('bearer ')) {
    return new Response(
      JSON.stringify({ success: false, error: 'Unauthorized' }),
      { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
  {
    const token = authHeader.slice(7).trim();
    const serviceKeyEnv = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!serviceKeyEnv || token !== serviceKeyEnv) {
      const authClient = createClient(
        Deno.env.get('SUPABASE_URL')!,
        Deno.env.get('SUPABASE_ANON_KEY')!,
      );
      const { data, error } = await authClient.auth.getUser(token);
      if (error || !data?.user) {
        return new Response(
          JSON.stringify({ success: false, error: 'Unauthorized' }),
          { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
    }
  }



  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabase = createClient(supabaseUrl, serviceRoleKey);

    const { postIds, siteId, jobId, fontFamily }: { postIds: string[]; siteId: string; jobId: string; fontFamily?: string } = await req.json();

    if (!postIds?.length || !siteId || !jobId) {
      return new Response(
        JSON.stringify({ success: false, error: 'Missing postIds, siteId, or jobId' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    console.log(`Republishing ${postIds.length} posts to site ${siteId} for job ${jobId}`);

    const { data: site, error: siteError } = await supabase
      .from('wordpress_sites')
      .select('*')
      .eq('id', siteId)
      .single();

    if (siteError || !site) {
      return new Response(
        JSON.stringify({ success: false, error: 'WordPress site not found' }),
        { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    let wpUrl = site.site_url.trim();
    if (!wpUrl.startsWith('http://') && !wpUrl.startsWith('https://')) wpUrl = 'https://' + wpUrl;
    if (!wpUrl.endsWith('/')) wpUrl += '/';
    const wpApiBase = `${wpUrl}wp-json/wp/v2/posts`;
    const credentials = btoa(`${site.username}:${site.application_password}`);

    let editorIds: number[] = [];
    try {
      const editorsResponse = await fetch(`${wpUrl}wp-json/wp/v2/users?roles=editor&per_page=100`, {
        headers: { 'Authorization': `Basic ${credentials}` }
      });
      if (editorsResponse.ok) {
        const editors = await editorsResponse.json();
        if (Array.isArray(editors)) editorIds = editors.map((e: any) => e.id);
      }
    } catch (e) {
      console.error('Error fetching editors:', e);
    }

    const { data: posts, error: postsError } = await supabase
      .from('posts')
      .select('*')
      .in('id', postIds);

    if (postsError || !posts?.length) {
      return new Response(
        JSON.stringify({ success: false, error: 'No posts found' }),
        { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const { data: job } = await supabase
      .from('bulk_generation_jobs')
      .select('completed_posts')
      .eq('id', jobId)
      .single();

    const completedPosts: any[] = Array.isArray(job?.completed_posts) ? [...job.completed_posts] : [];
    const results: { postId: string; success: boolean; updated?: boolean; error?: string }[] = [];

    for (let i = 0; i < posts.length; i++) {
      const post = posts[i];
      const isUpdate = !!post.wordpress_post_id;
      console.log(`Republishing [${i + 1}/${posts.length}]: "${post.title}" (${isUpdate ? `update WP id ${post.wordpress_post_id}` : 'new post'})`);

      // Re-render joke HTML if applicable, otherwise leave content untouched.
      const renderedContent = repairRecipeNotes(maybeRewriteJokeContent(post.content, fontFamily));
      // Persist the updated content back so future actions show the new HTML.
      if (renderedContent !== post.content) {
        await supabase.from('posts').update({ content: renderedContent }).eq('id', post.id);
      }

      // Featured image upload only when creating a new WP post (avoid re-uploading on updates).
      let wpMediaId: number | null = null;
      if (!isUpdate && post.featured_image_url) {
        try {
          let imgBlob: Blob;
          if (post.featured_image_url.startsWith('data:')) {
            const matches = post.featured_image_url.match(/^data:([^;]+);base64,(.+)$/);
            if (matches) {
              const mimeType = matches[1];
              const binaryString = atob(matches[2]);
              const bytes = new Uint8Array(binaryString.length);
              for (let j = 0; j < binaryString.length; j++) bytes[j] = binaryString.charCodeAt(j);
              imgBlob = new Blob([bytes], { type: mimeType });
            } else {
              throw new Error('Invalid data URL format');
            }
          } else {
            const imgResp = await fetch(post.featured_image_url);
            if (!imgResp.ok) throw new Error(`Failed to fetch image: ${imgResp.status}`);
            imgBlob = await imgResp.blob();
          }
          const slug = post.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
          const mediaResp = await fetch(`${wpUrl}wp-json/wp/v2/media`, {
            method: 'POST',
            headers: {
              'Authorization': `Basic ${credentials}`,
              'Content-Disposition': `attachment; filename="${slug}.png"`,
              'Content-Type': imgBlob.type || 'image/png',
            },
            body: imgBlob,
          });
          if (mediaResp.ok) {
            const media = await mediaResp.json();
            wpMediaId = media.id;
          }
        } catch (imgErr) {
          console.error('Error uploading featured image:', imgErr);
        }
      }

      // Get or create WordPress categories from post.categories
      let categoryIds: number[] = [];
      const postCategories: string[] = Array.isArray(post.categories) ? post.categories : [];
      for (const catName of postCategories.slice(0, 5)) {
        try {
          const searchResp = await fetch(`${wpUrl}wp-json/wp/v2/categories?search=${encodeURIComponent(catName)}`, {
            headers: { 'Authorization': `Basic ${credentials}` }
          });
          if (searchResp.ok) {
            const existing = await searchResp.json();
            const exact = Array.isArray(existing)
              ? existing.find((c: any) => c.name.toLowerCase() === catName.toLowerCase())
              : null;
            if (exact) {
              categoryIds.push(exact.id);
              continue;
            }
          }
          const createResp = await fetch(`${wpUrl}wp-json/wp/v2/categories`, {
            method: 'POST',
            headers: { 'Authorization': `Basic ${credentials}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: catName }),
          });
          if (createResp.ok) {
            const newCat = await createResp.json();
            categoryIds.push(newCat.id);
          } else {
            console.error(`Failed to create category "${catName}":`, createResp.status, await createResp.text());
          }
        } catch (catErr) {
          console.error(`Error processing category "${catName}":`, catErr);
        }
      }

      const wpPostData: any = {
        title: post.title,
        content: stripAsterisksGlobal(renderedContent || ''),
        excerpt: stripAsterisksGlobal(post.excerpt || ''),
        status: 'publish',
      };
      if (wpMediaId) wpPostData.featured_media = wpMediaId;
      if (categoryIds.length > 0) wpPostData.categories = categoryIds;
      if (!isUpdate && editorIds.length > 0) wpPostData.author = editorIds[i % editorIds.length];

      const targetUrl = isUpdate ? `${wpApiBase}/${post.wordpress_post_id}` : wpApiBase;

      const WP_MAX_RETRIES = 2;
      let wpResponse: Response | null = null;
      let wpResponseText = '';
      let wpLastError: Error | null = null;

      for (let attempt = 0; attempt <= WP_MAX_RETRIES; attempt++) {
        try {
          if (attempt > 0) await new Promise(r => setTimeout(r, 3000));
          wpResponse = await fetch(targetUrl, {
            method: 'POST',
            headers: {
              'Authorization': `Basic ${credentials}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(wpPostData),
          });
          wpResponseText = await wpResponse.text();
          wpLastError = null;
          break;
        } catch (fetchError) {
          wpLastError = fetchError instanceof Error ? fetchError : new Error('WP fetch failed');
        }
      }

      if (wpLastError || !wpResponse) {
        results.push({ postId: post.id, success: false, error: wpLastError?.message || 'WordPress publish failed' });
        continue;
      }

      if (wpResponse.ok) {
        if (wpResponseText.trimStart().startsWith('<')) {
          results.push({ postId: post.id, success: false, error: 'WordPress returned HTML instead of JSON' });
          continue;
        }
        const wpResult = JSON.parse(wpResponseText);
        console.log(`${isUpdate ? 'Updated' : 'Published'} "${post.title}" — WP id ${wpResult.id}`);

        await supabase
          .from('posts')
          .update({
            status: 'published',
            published_at: new Date().toISOString(),
            wordpress_post_id: wpResult.id,
            site_id: siteId,
            error: null,
          })
          .eq('id', post.id);

        const entryIndex = completedPosts.findIndex((p: any) => p.postId === post.id);
        if (entryIndex !== -1) {
          completedPosts[entryIndex] = {
            ...completedPosts[entryIndex],
            published: true,
            wordpressPostId: wpResult.id,
            error: undefined,
          };
        }

        results.push({ postId: post.id, success: true, updated: isUpdate });
      } else {
        results.push({ postId: post.id, success: false, error: `WordPress error: ${wpResponse.status} — ${wpResponseText.slice(0, 200)}` });
      }

      if (i < posts.length - 1) await new Promise(r => setTimeout(r, 500));
    }

    await supabase
      .from('bulk_generation_jobs')
      .update({ completed_posts: completedPosts })
      .eq('id', jobId);

    const successCount = results.filter(r => r.success).length;
    const failCount = results.filter(r => !r.success).length;
    const updatedCount = results.filter(r => r.updated).length;
    console.log(`Republish complete: ${successCount} succeeded (${updatedCount} updated existing), ${failCount} failed`);

    return new Response(
      JSON.stringify({ success: true, results, successCount, failCount, updatedCount }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    console.error('Republish error:', error);
    return new Response(
      JSON.stringify({ success: false, error: error instanceof Error ? error.message : 'Unknown error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
