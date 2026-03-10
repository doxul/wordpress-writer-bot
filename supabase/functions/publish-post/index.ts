import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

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

    // Prepare the post data for WordPress
    const wpPostData: any = {
      title: post.title,
      content: post.content,
      excerpt: post.excerpt || '',
      status: 'publish',
    };
    
    // Include FIFU meta in initial post creation so save_post hooks fire
    if (post.featured_image_url) {
      wpPostData.meta = { fifu_image_url: post.featured_image_url };
      console.log('Including FIFU image URL in post creation:', post.featured_image_url);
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

    console.log('Sending to WordPress API:', wpApiUrl);

    // Send to WordPress
    const wpResponse = await fetch(wpApiUrl, {
      method: 'POST',
      headers: {
        'Authorization': `Basic ${credentials}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(wpPostData),
    });

    const wpResponseText = await wpResponse.text();
    console.log('WordPress response status:', wpResponse.status);

    if (!wpResponse.ok) {
      console.error('WordPress API error:', wpResponseText);
      
      // Update post status to failed
      await supabase
        .from('posts')
        .update({ status: 'failed', error: `WordPress error: ${wpResponse.status}` })
        .eq('id', postId);

      return new Response(
        JSON.stringify({ 
          success: false, 
          error: `WordPress API error: ${wpResponse.status}`,
          details: wpResponseText
        }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Parse WordPress response
    const wpResult = JSON.parse(wpResponseText);
    console.log('WordPress post created with ID:', wpResult.id);

    // Re-save the post to trigger FIFU save_post hooks for featured image
    if (post.featured_image_url) {
      try {
        console.log('Re-saving post to trigger FIFU hooks...');
        const resaveResponse = await fetch(`${wpApiUrl}/${wpResult.id}`, {
          method: 'PUT',
          headers: {
            'Authorization': `Basic ${credentials}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            meta: { fifu_image_url: post.featured_image_url, _thumbnail_id: '-1' }
          }),
        });
        console.log('FIFU re-save response status:', resaveResponse.status);
        if (!resaveResponse.ok) {
          const resaveText = await resaveResponse.text();
          console.warn('FIFU re-save warning:', resaveText);
        }
      } catch (resaveError) {
        console.warn('FIFU re-save failed (non-fatal):', resaveError);
      }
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
