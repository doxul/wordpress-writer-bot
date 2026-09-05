import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const PUBLISH_BUILD_TAG = 'v2026-09-05-image-delivery-fallback';
console.log(`publish-post BUILD=${PUBLISH_BUILD_TAG} (module load)`);

function stripAsterisks(s: string | null | undefined): string {
  if (!s) return s || '';
  return s
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/\*/g, '');
}

// Wrap the source URL through images.weserv.nl so the WP frontend isn't blocked
// by hotlink protection / Referer policy on hosts like lisimg.com, indianexpress.com,
// justjaredjr.com. weserv strips the cross-site Referer and serves bytes with
// permissive CORS — the image renders for every visitor regardless of source host.
function toProxiedImageUrl(src: string): string {
  if (!src) return src;
  // Strip protocol for weserv (it expects host/path with no scheme).
  const stripped = src.replace(/^https?:\/\//i, '');
  // Width-only resize preserves the original aspect ratio so portraits aren't
  // cropped to 16:9. `we` = "without enlargement": a source narrower than 1600px
  // is served at its native width instead of being upscaled into a blurry hero.
  return `https://images.weserv.nl/?url=${encodeURIComponent(stripped)}&w=1600&we&output=jpg&q=88`;
}

// Featured-image block: render as a real <img> so the browser always shows it,
// but route src through the weserv proxy to defeat hotlink blocks. Mark the tag
// with multiple skip-lazy hints so the WP lazy-load plugin won't replace it
// with an SVG placeholder.
// Some hosts refuse the weserv proxy (people.com returns 403, others 302), and
// weserv then answers with a small JSON error body — the live post showed a broken
// image. Verify the proxied URL actually serves image bytes and hot-link the
// source directly when it does not.
async function fetchIsImage(url: string, timeoutMs = 10000): Promise<boolean> {
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    const r = await fetch(url, { signal: ctl.signal, headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36' } });
    clearTimeout(timer);
    if (!r.ok) { await r.body?.cancel().catch(() => {}); return false; }
    const ct = (r.headers.get('content-type') || '').toLowerCase();
    const buf = await r.arrayBuffer().catch(() => null);
    if (!buf) return false;
    return ct.startsWith('image/') && buf.byteLength > 5000;
  } catch {
    return false;
  }
}

async function resolveDisplayImageUrl(src: string): Promise<string> {
  if (!src) return src;
  const proxied = toProxiedImageUrl(src);
  if (await fetchIsImage(proxied)) return proxied;
  if (await fetchIsImage(src)) {
    console.log(`Featured image: weserv refused host, hot-linking source directly: ${src.substring(0, 90)}`);
    return src;
  }
  console.log(`Featured image: neither proxy nor source loads, using proxy URL anyway: ${src.substring(0, 90)}`);
  return proxied;
}

async function buildFeaturedImageBlock(src: string, alt: string): Promise<string> {
  const altSafe = (alt || '').replace(/"/g, '&quot;');
  const proxied = await resolveDisplayImageUrl(src);
  return `<img src="${proxied}" alt="${altSafe}" class="hotlinked-featured skip-lazy no-lazyload" style="width:100%;max-width:100%;height:auto;display:block;margin-bottom:1rem;" />`;
}

// Idempotent stripper: removes any prior featured-image block (img, div, or
// div+noscript) so re-publishing never doubles up.
const FEATURED_LEAD_STRIP_RE = /^\s*(?:<div\b[^>]*class="[^"]*hotlinked-featured[^"]*"[^>]*>\s*<\/div>\s*(?:<noscript>\s*<img\b[^>]*>\s*<\/noscript>\s*)?|<img\b[^>]*class="[^"]*hotlinked-featured[^"]*"[^>]*\/?>\s*|<img\b[^>]*>\s*)/i;

interface PublishRequest {
  postId: string;
  siteId: string;
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      console.error('No authorization header');
      return new Response(
        JSON.stringify({ success: false, error: 'Unauthorized' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Create Supabase client with user's auth
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } }
    });

    const { postId, siteId }: PublishRequest = await req.json();
    console.log('Publishing post:', postId, 'to site:', siteId);

    // Fetch the post
    const { data: post, error: postError } = await supabase
      .from('posts')
      .select('*')
      .eq('id', postId)
      .single();

    if (postError || !post) {
      console.error('Post not found:', postError);
      return new Response(
        JSON.stringify({ success: false, error: 'Post not found' }),
        { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Fetch the WordPress site
    const { data: site, error: siteError } = await supabase
      .from('wordpress_sites')
      .select('*')
      .eq('id', siteId)
      .single();

    if (siteError || !site) {
      console.error('WordPress site not found:', siteError);
      return new Response(
        JSON.stringify({ success: false, error: 'WordPress site not found' }),
        { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    console.log('Publishing to WordPress site:', site.site_url);

    // Build WordPress API URL - ensure https:// prefix
    let wpUrl = site.site_url.trim();
    if (!wpUrl.startsWith('http://') && !wpUrl.startsWith('https://')) {
      wpUrl = 'https://' + wpUrl;
    }
    if (!wpUrl.endsWith('/')) wpUrl += '/';
    const wpApiUrl = `${wpUrl}wp-json/wp/v2/posts`;

    // Create Basic Auth header
    const credentials = btoa(`${site.username}:${site.application_password}`);
    
    // Fetch WordPress editors for author assignment
    let editorId: number | null = null;
    try {
      const editorsResponse = await fetch(`${wpUrl}wp-json/wp/v2/users?roles=editor&per_page=100`, {
        headers: { 'Authorization': `Basic ${credentials}` }
      });
      
      if (editorsResponse.ok) {
        const editors = await editorsResponse.json();
        if (Array.isArray(editors) && editors.length > 0) {
          // Pick a random editor for single post publishing
          const randomIndex = Math.floor(Math.random() * editors.length);
          editorId = editors[randomIndex].id;
          console.log(`Found ${editors.length} editor(s), assigning to editor ID: ${editorId}`);
        } else {
          console.log('No editors found on WordPress site, using default author');
        }
      }
    } catch (error) {
      console.error('Error fetching WordPress editors:', error);
    }

    // First, get or create tags in WordPress
    let tagIds: number[] = [];
    const postKeywords = post.keywords || [];
    
    if (postKeywords.length > 0) {
      console.log('Processing tags:', postKeywords);
      
      for (const tagName of postKeywords.slice(0, 5)) { // Limit to 5 tags
        try {
          // Check if tag exists
          const searchResponse = await fetch(`${wpUrl}wp-json/wp/v2/tags?search=${encodeURIComponent(tagName)}`, {
            headers: { 'Authorization': `Basic ${credentials}` }
          });
          const existingTags = await searchResponse.json();
          
          const exactMatch = existingTags.find((t: any) => t.name.toLowerCase() === tagName.toLowerCase());
          
          if (exactMatch) {
            tagIds.push(exactMatch.id);
            console.log(`Found existing tag: ${tagName} (ID: ${exactMatch.id})`);
          } else {
            // Create new tag
            const createResponse = await fetch(`${wpUrl}wp-json/wp/v2/tags`, {
              method: 'POST',
              headers: {
                'Authorization': `Basic ${credentials}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({ name: tagName }),
            });
            
            if (createResponse.ok) {
              const newTag = await createResponse.json();
              tagIds.push(newTag.id);
              console.log(`Created new tag: ${tagName} (ID: ${newTag.id})`);
            }
          }
        } catch (tagError) {
          console.error(`Error processing tag "${tagName}":`, tagError);
        }
      }
    }

    // Featured image: hot-link the URL on the post (which came from Google/Bing/DDG
    // search in generate-post). No Cloud upload, no AI generation.
    const featuredUrl: string | null = post.featured_image_url || null;
    let imageError: string | null = null;
    if (!featuredUrl) {
      imageError = 'published without image: no search result available';
      console.warn(imageError);
    }

    // Build content with the featured-image block at top (idempotent — strip any
    // pre-existing leading block/<img> first so we never end up with two).
    const baseContent = stripAsterisks(post.content || '').replace(FEATURED_LEAD_STRIP_RE, '');
    let finalContent = baseContent;
    if (featuredUrl) {
      finalContent = `${await buildFeaturedImageBlock(featuredUrl, post.title || '')}\n${baseContent}`;
    }

    // Prepare the post data for WordPress
    const wpPostData: any = {
      title: post.title,
      content: finalContent,
      excerpt: stripAsterisks(post.excerpt || ''),
      status: 'publish',
      featured_media: 0,
    };

    // Assign post to editor if available
    if (editorId) {
      wpPostData.author = editorId;
      console.log('Assigning post to editor ID:', editorId);
    }

    // Add tags if we have any
    if (tagIds.length > 0) {
      wpPostData.tags = tagIds;
      console.log('Adding tag IDs to post:', tagIds);
    }

    // POST to WordPress. When the post row already carries a WordPress id we
    // update that post in place (same URL/slug) instead of creating a duplicate.
    const existingWpId = Number((post as any).wordpress_post_id) || 0;
    const targetUrl = existingWpId ? `${wpApiUrl}/${existingWpId}` : wpApiUrl;
    console.log(`Sending to WordPress API: ${targetUrl}${existingWpId ? ' (update in place)' : ''}`);
    const wpResponse = await fetch(targetUrl, {
      method: 'POST',
      headers: { 'Authorization': `Basic ${credentials}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(wpPostData),
    });

    const wpResponseText = await wpResponse.text();
    if (!wpResponse.ok) {
      console.error('WordPress API error:', wpResponse.status, wpResponseText);
      throw new Error(`WordPress error ${wpResponse.status}: ${wpResponseText.slice(0, 240)}`);
    }
    const wpResult = JSON.parse(wpResponseText);
    console.log(`WordPress post created with ID: ${wpResult.id}`);

    // Update post status in database
    const { error: updateError } = await supabase
      .from('posts')
      .update({
        status: 'published',
        published_at: new Date().toISOString(),
        wordpress_post_id: wpResult.id,
        site_id: siteId,
        error: featuredUrl ? null : (imageError || 'published without image')
      })
      .eq('id', postId);

    if (updateError) {
      console.error('Failed to update post status:', updateError);
    }

    console.log('Post published successfully!');


    return new Response(
      JSON.stringify({ 
        success: true, 
        wordpressPostId: wpResult.id,
        wordpressUrl: wpResult.link
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error) {
    console.error('Error publishing post:', error);
    return new Response(
      JSON.stringify({ 
        success: false, 
        error: error instanceof Error ? error.message : 'Failed to publish post' 
      }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
