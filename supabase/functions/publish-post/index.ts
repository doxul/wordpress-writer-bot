import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function stripAsterisks(s: string | null | undefined): string {
  if (!s) return s || '';
  return s
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/\*/g, '');
}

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

    // Resolve / generate featured image, upload to Cloud `post-images` bucket.
    // Up to 3 attempts to generate; if all fail we still publish without an image.
    const admin = createClient(supabaseUrl, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    let cloudImageUrl: string | null = null;
    let imageError: string | null = null;

    async function uploadBytesToCloud(bytes: Uint8Array, contentType: string): Promise<string> {
      const ext = contentType.includes('png') ? 'png'
        : contentType.includes('webp') ? 'webp'
        : contentType.includes('gif') ? 'gif' : 'jpg';
      const path = `${siteId}/post-${postId}-${Date.now()}.${ext}`;
      const { error: upErr } = await admin.storage.from('post-images').upload(path, bytes, { contentType, upsert: true });
      if (upErr) throw upErr;
      return admin.storage.from('post-images').getPublicUrl(path).data.publicUrl;
    }

    if (post.featured_image_url) {
      try {
        if (/supabase\.co\/storage\/v1\/object\/public\/post-images\//.test(post.featured_image_url)) {
          cloudImageUrl = post.featured_image_url;
        } else {
          let bytes: Uint8Array;
          let contentType = 'image/jpeg';
          if (post.featured_image_url.startsWith('data:')) {
            const m = post.featured_image_url.match(/^data:([^;]+);base64,(.+)$/);
            if (m) {
              contentType = m[1];
              const bin = atob(m[2]);
              bytes = new Uint8Array(bin.length);
              for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            } else {
              throw new Error('invalid data URL');
            }
          } else {
            const r = await fetch(post.featured_image_url);
            if (!r.ok) throw new Error(`fetch image ${r.status}`);
            contentType = r.headers.get('content-type') || 'image/jpeg';
            bytes = new Uint8Array(await r.arrayBuffer());
          }
          cloudImageUrl = await uploadBytesToCloud(bytes, contentType);
          await admin.from('posts').update({ featured_image_url: cloudImageUrl }).eq('id', postId);
        }
      } catch (e) {
        console.error('Failed to upload existing featured image to Cloud:', e);
      }
    }

    if (!cloudImageUrl) {
      const lovableKey = Deno.env.get('LOVABLE_API_KEY');
      if (!lovableKey) {
        imageError = 'LOVABLE_API_KEY missing — cannot generate image';
        console.error(imageError);
      } else {
        const imgPrompt = `Editorial featured image for an article titled "${post.title}". Cinematic, high quality, no text, no watermarks, no logos.`;
        for (let attempt = 1; attempt <= 3; attempt++) {
          try {
            console.log(`Image generation attempt ${attempt}/3`);
            const res = await fetch('https://ai.gateway.lovable.dev/v1/images/generations', {
              method: 'POST',
              headers: { 'Authorization': `Bearer ${lovableKey}`, 'Content-Type': 'application/json' },
              body: JSON.stringify({
                model: 'google/gemini-2.5-flash-image',
                prompt: imgPrompt,
                size: '1024x1024',
                n: 1,
              }),
            });
            if (!res.ok) {
              const t = await res.text().catch(() => '');
              throw new Error(`gateway ${res.status}: ${t.slice(0, 200)}`);
            }
            const json = await res.json();
            const b64 = json?.data?.[0]?.b64_json;
            if (!b64) throw new Error('no b64_json in response');
            const bin = atob(b64);
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            cloudImageUrl = await uploadBytesToCloud(bytes, 'image/png');
            await admin.from('posts').update({ featured_image_url: cloudImageUrl }).eq('id', postId);
            imageError = null;
            console.log(`Image generated on attempt ${attempt}: ${cloudImageUrl}`);
            break;
          } catch (e) {
            imageError = e instanceof Error ? e.message : String(e);
            console.error(`Image attempt ${attempt} failed:`, imageError);
          }
        }
      }
    }

    // Build content with a single inline <img> at top (idempotent). No FIFU.
    const baseContent = stripAsterisks(post.content || '');
    let finalContent = baseContent;
    if (cloudImageUrl) {
      const altSafe = (post.title || '').replace(/"/g, '&quot;');
      const imgTag = `<img src="${cloudImageUrl}" alt="${altSafe}" class="hotlinked-featured" style="width:100%;height:auto;display:block;margin-bottom:1rem;" />`;
      const hasTopImg = /^\s*<img[^>]*class="[^"]*hotlinked-featured[^"]*"[^>]*>/i.test(baseContent);
      finalContent = hasTopImg ? baseContent : `${imgTag}\n${baseContent}`;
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

    // POST to WordPress
    console.log(`Sending to WordPress API: ${wpApiUrl}`);
    const wpResponse = await fetch(wpApiUrl, {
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
        error: cloudImageUrl ? null : (imageError ? `published without image: ${imageError}` : 'published without image')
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
