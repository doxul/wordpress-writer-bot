import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

interface Body {
  templateId?: string;
  siteId?: string;
  count?: number;
  autoPublish?: boolean;
  rssFeeds?: string[];
  rewritePrompt?: string;
  itemCountFallback?: number;
}

interface RssItem {
  title: string;
  link: string;
  description: string;
  pubDate: number; // ms timestamp
  guid: string;
  image?: string;
  source: string;
  categories: string[];
}

const DEFAULT_REWRITE_PROMPT = `You are an opinionated fashion editor. Rewrite the news article below in your own editorial voice with added cultural commentary, context and a clear opinion. 600-900 words, SEO-friendly H2 subheadings, engaging intro hook, strong closing take. Do NOT copy sentences verbatim. Output clean HTML (no <html>/<body> wrapper, just article tags like <h2>, <p>, <ul>).

Original title: {title}
Original source: {source}
Original URL: {url}
Original content: {description}

Return ONLY a JSON object (no markdown fences) with this exact shape:
{"title": "punchy SEO title under 70 chars", "excerpt": "1-sentence summary under 160 chars", "content": "<p>...HTML body...</p>"}`;

function decodeEntities(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, " ");
}

function pick(xml: string, tag: string): string {
  const m = xml.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i"));
  return m ? decodeEntities(m[1]).trim() : "";
}

function pickAttr(xml: string, tag: string, attr: string): string {
  const m = xml.match(new RegExp(`<${tag}[^>]*\\s${attr}=["']([^"']+)["']`, "i"));
  return m ? m[1] : "";
}

function extractImage(itemXml: string, descriptionHtml: string): string | undefined {
  const mediaContent = pickAttr(itemXml, "media:content", "url");
  if (mediaContent) return mediaContent;
  const mediaThumb = pickAttr(itemXml, "media:thumbnail", "url");
  if (mediaThumb) return mediaThumb;
  const enclosure = pickAttr(itemXml, "enclosure", "url");
  if (enclosure) return enclosure;
  const imgInDesc = descriptionHtml.match(/<img[^>]+src=["']([^"']+)["']/i);
  if (imgInDesc) return imgInDesc[1];
  return undefined;
}

function parseFeed(xml: string, fallbackSource: string): RssItem[] {
  const channelTitle = pick(xml, "title") || fallbackSource;
  const isAtom = /<feed[\s>]/i.test(xml);
  const items: RssItem[] = [];

  const extractCategories = (e: string): string[] => {
    const cats: string[] = [];
    // RSS <category>foo</category> or with attrs
    const rssRe = /<category[^>]*>([\s\S]*?)<\/category>/gi;
    let m;
    while ((m = rssRe.exec(e)) !== null) {
      const v = decodeEntities(m[1]).trim();
      if (v) cats.push(v);
    }
    // Atom <category term="foo" />
    const atomRe = /<category[^>]*\sterm=["']([^"']+)["']/gi;
    while ((m = atomRe.exec(e)) !== null) {
      const v = decodeEntities(m[1]).trim();
      if (v) cats.push(v);
    }
    // Dedupe + filter junk
    const seen = new Set<string>();
    return cats
      .filter((c) => c.length > 1 && c.length < 60)
      .filter((c) => {
        const k = c.toLowerCase();
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
  };

  if (isAtom) {
    const entryRe = /<entry[\s>][\s\S]*?<\/entry>/gi;
    const entries = xml.match(entryRe) || [];
    for (const e of entries) {
      const title = pick(e, "title");
      const link = pickAttr(e, "link", "href") || pick(e, "id");
      const description = pick(e, "summary") || pick(e, "content");
      const pubRaw = pick(e, "updated") || pick(e, "published");
      const guid = pick(e, "id") || link;
      const img = extractImage(e, description);
      const categories = extractCategories(e);
      if (title && link) {
        items.push({
          title, link, description,
          pubDate: pubRaw ? Date.parse(pubRaw) || 0 : 0,
          guid, image: img, source: channelTitle, categories,
        });
      }
    }
  } else {
    const itemRe = /<item[\s>][\s\S]*?<\/item>/gi;
    const its = xml.match(itemRe) || [];
    for (const e of its) {
      const title = pick(e, "title");
      const link = pick(e, "link");
      const description = pick(e, "description") || pick(e, "content:encoded");
      const pubRaw = pick(e, "pubDate") || pick(e, "dc:date");
      const guid = pick(e, "guid") || link;
      const img = extractImage(e, description);
      const categories = extractCategories(e);
      if (title && link) {
        items.push({
          title, link, description,
          pubDate: pubRaw ? Date.parse(pubRaw) || 0 : 0,
          guid, image: img, source: channelTitle, categories,
        });
      }
    }
  }
  return items;
}

function isPrivateIp(ip: string): boolean {
  // IPv4
  const m = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (m) {
    const [a, b] = [parseInt(m[1], 10), parseInt(m[2], 10)];
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 0) return true;
    if (a === 169 && b === 254) return true; // link-local (incl. cloud metadata 169.254.169.254)
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }
  // IPv6 — treat anything non-global as private
  const lower = ip.toLowerCase();
  if (lower === "::1" || lower === "::") return true;
  if (lower.startsWith("fe80:") || lower.startsWith("fc") || lower.startsWith("fd")) return true;
  if (lower.startsWith("::ffff:")) return isPrivateIp(lower.slice(7));
  return false;
}

async function isSafeFeedUrl(url: string): Promise<boolean> {
  let parsed: URL;
  try { parsed = new URL(url); } catch { return false; }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
  const host = parsed.hostname.replace(/^\[|\]$/g, "");
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal") || host.endsWith(".local")) return false;
  // If host is a literal IP, check it directly.
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":")) {
    return !isPrivateIp(host);
  }
  // Otherwise resolve DNS and reject if any address is private.
  try {
    const results = await Promise.allSettled([
      Deno.resolveDns(host, "A"),
      Deno.resolveDns(host, "AAAA"),
    ]);
    const addrs: string[] = [];
    for (const r of results) if (r.status === "fulfilled") addrs.push(...r.value);
    if (!addrs.length) return false;
    return addrs.every((ip) => !isPrivateIp(ip));
  } catch {
    return false;
  }
}

async function fetchFeed(url: string): Promise<RssItem[]> {
  try {
    if (!(await isSafeFeedUrl(url))) {
      console.log(`Feed ${url} rejected: unsafe/private URL`);
      return [];
    }
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 8000);
    const res = await fetch(url, {
      signal: ctrl.signal,
      redirect: "manual",
      headers: { "User-Agent": "Mozilla/5.0 (compatible; FashionNewsBot/1.0)" },
    });
    clearTimeout(t);
    if (res.status >= 300 && res.status < 400) {
      console.log(`Feed ${url} returned redirect ${res.status} — not following (SSRF guard)`);
      return [];
    }
    if (!res.ok) {
      console.log(`Feed ${url} returned ${res.status}`);
      return [];
    }
    const xml = await res.text();
    const host = new URL(url).hostname;
    return parseFeed(xml, host);
  } catch (err) {
    console.log(`Feed ${url} failed:`, err instanceof Error ? err.message : err);
    return [];
  }
}


async function rewriteWithMistral(item: RssItem, rewritePrompt: string): Promise<{ title: string; excerpt: string; content: string }> {
  const apiKey = Deno.env.get("MISTRAL_API_KEY");
  if (!apiKey) throw new Error("MISTRAL_API_KEY is not configured");

  const stripped = item.description.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 4000);

  const prompt = (rewritePrompt || DEFAULT_REWRITE_PROMPT)
    .replaceAll("{title}", item.title)
    .replaceAll("{source}", item.source)
    .replaceAll("{url}", item.link)
    .replaceAll("{description}", stripped);

  const res = await fetch("https://api.mistral.ai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "mistral-large-latest",
      messages: [{ role: "user", content: prompt }],
      response_format: { type: "json_object" },
      temperature: 0.8,
    }),
  });

  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Mistral error ${res.status}: ${txt.slice(0, 300)}`);
  }
  const json = await res.json();
  const raw = json.choices?.[0]?.message?.content || "{}";
  const cleaned = raw.replace(/```json\s*/gi, "").replace(/```\s*$/g, "").trim();
  const parsed = JSON.parse(cleaned);
  return {
    title: String(parsed.title || item.title).slice(0, 200),
    excerpt: String(parsed.excerpt || "").slice(0, 300),
    content: String(parsed.content || ""),
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  // Auth guard MUST run before any DB access to prevent templateId-based bypass.
  const authHeader = req.headers.get('Authorization');
  if (!authHeader || !authHeader.toLowerCase().startsWith('bearer ')) {
    return new Response(
      JSON.stringify({ success: false, error: 'Unauthorized' }),
      { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }


  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const authHeader = req.headers.get("Authorization") || "";
    const supabase = createClient(supabaseUrl, serviceKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const body: Body = await req.json();
    const count = Math.max(1, Math.min(10, body.count || 5));

    let rssFeeds: string[] = body.rssFeeds || [];
    let rewritePrompt = body.rewritePrompt || "";
    let userId: string | null = null;
    let templateUuid: string | null = null;

    if (body.templateId && !body.templateId.startsWith("default-")) {
      const { data: tpl, error } = await supabase
        .from("content_templates")
        .select("*")
        .eq("id", body.templateId)
        .maybeSingle();
      if (error) console.log("template lookup error", error);
      if (tpl) {
        userId = tpl.user_id;
        templateUuid = tpl.id;
        if (!rssFeeds.length && Array.isArray((tpl as any).rss_feeds)) {
          rssFeeds = (tpl as any).rss_feeds as string[];
        }
        if (!rewritePrompt && (tpl as any).rewrite_prompt) {
          rewritePrompt = (tpl as any).rewrite_prompt;
        }
      }
    }

    if (!rssFeeds.length) {
      return new Response(JSON.stringify({ success: false, error: "No RSS feeds configured" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!userId) {
      const { data: { user } } = await supabase.auth.getUser();
      userId = user?.id || null;
    }
    if (!userId) {
      return new Response(JSON.stringify({ success: false, error: "Not authenticated" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    console.log(`Fetching ${rssFeeds.length} feeds...`);
    const feedResults = await Promise.all(rssFeeds.map(fetchFeed));
    let allItems = feedResults.flat();
    console.log(`Got ${allItems.length} total items`);

    // Sort newest first
    allItems.sort((a, b) => b.pubDate - a.pubDate);

    // Dedupe against processed_rss_items
    const guids = allItems.map((i) => i.guid);
    const { data: processed } = await supabase
      .from("processed_rss_items")
      .select("item_guid")
      .eq("user_id", userId)
      .in("item_guid", guids.slice(0, 1000));
    const processedSet = new Set((processed || []).map((p: any) => p.item_guid));
    allItems = allItems.filter((i) => !processedSet.has(i.guid));

    const toProcess = allItems.slice(0, count);
    console.log(`Will process ${toProcess.length} new items`);

    const created: any[] = [];
    const failed: any[] = [];

    for (const item of toProcess) {
      try {
        const rewrite = await rewriteWithMistral(item, rewritePrompt);
        const sourceFooter = `<p style="margin-top:32px;font-size:14px;color:#666;border-top:1px solid #eee;padding-top:16px;"><em>Source: <a href="${item.link}" rel="nofollow noopener" target="_blank">${item.source}</a></em></p>`;
        const imageBlock = item.image
          ? `<p><img src="${item.image}" alt="${rewrite.title.replace(/"/g, "&quot;")}" style="width:100%;height:auto;border-radius:8px;" /></p>`
          : "";
        const finalHtml = `${imageBlock}${rewrite.content}${sourceFooter}`;

        const { data: post, error: postErr } = await supabase
          .from("posts")
          .insert({
            user_id: userId,
            site_id: body.siteId || null,
            title: rewrite.title,
            content: finalHtml,
            excerpt: rewrite.excerpt,
            keywords: [item.source],
            status: "ready",
            ai_provider: "mistral",
            ai_model: "mistral-large-latest",
            featured_image_url: item.image || null,
            template_id: templateUuid,
            categories: item.categories?.length ? item.categories.slice(0, 5) : [item.source],
          })
          .select()
          .single();

        if (postErr) throw postErr;

        await supabase.from("processed_rss_items").insert({
          user_id: userId,
          template_id: templateUuid,
          item_guid: item.guid,
          item_url: item.link,
          source_name: item.source,
        });

        created.push({ id: post.id, title: rewrite.title, source: item.source });
      } catch (err) {
        console.error(`Failed item "${item.title}":`, err instanceof Error ? err.message : err);
        failed.push({ title: item.title, error: err instanceof Error ? err.message : String(err) });
      }
    }

    return new Response(JSON.stringify({
      success: true,
      created,
      failed,
      totalFetched: feedResults.flat().length,
      newAvailable: allItems.length,
    }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });

  } catch (err) {
    console.error("fashion-news-generate error:", err);
    return new Response(JSON.stringify({
      success: false,
      error: err instanceof Error ? err.message : String(err),
    }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});
