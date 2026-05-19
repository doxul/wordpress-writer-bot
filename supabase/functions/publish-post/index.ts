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

    // Upload featured image to WordPress media library
    let featuredMediaId: number | null = null;
    if (post.featured_image_url) {
      try {
        console.log('Uploading featured image to WordPress media library');
        let imgBlob: Blob;
        
        // Handle base64 data URLs from AI-generated images
        if (post.featured_image_url.startsWith('data:')) {
          const matches = post.featured_image_url.match(/^data:([^;]+);base64,(.+)$/);
          if (matches) {
            const mimeType = matches[1];
            const base64Data = matches[2];
            const binaryString = atob(base64Data);
            const bytes = new Uint8Array(binaryString.length);
            for (let i = 0; i < binaryString.length; i++) {
              bytes[i] = binaryString.charCodeAt(i);
            }
            imgBlob = new Blob([bytes], { type: mimeType });
          } else {
            throw new Error('Invalid data URL format');
          }
        } else {
          const imgResponse = await fetch(post.featured_image_url);
          if (!imgResponse.ok) throw new Error(`Failed to fetch image: ${imgResponse.status}`);
          imgBlob = await imgResponse.blob();
        }
        
        const slug = post.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
        const mediaResponse = await fetch(`${wpUrl}wp-json/wp/v2/media`, {
          method: 'POST',
          headers: {
            'Authorization': `Basic ${credentials}`,
            'Content-Disposition': `attachment; filename="${slug}.png"`,
            'Content-Type': imgBlob.type || 'image/png',
          },
          body: imgBlob,
        });
        if (mediaResponse.ok) {
          const media = await mediaResponse.json();
          featuredMediaId = media.id;
          console.log(`Uploaded featured image as WP media ID: ${featuredMediaId}`);
        } else {
          console.error('Failed to upload media:', mediaResponse.status, await mediaResponse.text());
        }
      } catch (imgError) {
        console.error('Error uploading featured image to WordPress:', imgError);
      }
    }

    // Prepare the post data for WordPress
    const wpPostData: any = {
      title: post.title,
      content: stripAsterisks(post.content || ''),
      excerpt: stripAsterisks(post.excerpt || ''),
      status: 'publish',
    };

    // Set featured image if uploaded
    if (featuredMediaId) {
      wpPostData.featured_media = featuredMediaId;
      console.log('Setting featured_media:', featuredMediaId);
    }
    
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

    // Update post status in database
    const { error: updateError } = await supabase
      .from('posts')
      .update({ 
        status: 'published', 
        published_at: new Date().toISOString(),
        wordpress_post_id: wpResult.id,
        site_id: siteId,
        error: null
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
