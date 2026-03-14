import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

interface CheckPostsRequest {
  siteId: string;
  topicNames: string[];
}

interface ExistingPost {
  topicName: string;
  postTitle: string;
  postId: number;
}

Deno.serve(async (req) => {
  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { siteId, topicNames } = await req.json() as CheckPostsRequest;
    
    console.log(`Checking WordPress for existing posts. Site: ${siteId}, Topics: ${topicNames.length}`);
    
    if (!siteId || !topicNames || topicNames.length === 0) {
      return new Response(
        JSON.stringify({ error: 'siteId and topicNames are required' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Get auth from request
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(
        JSON.stringify({ error: 'Authorization required' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const supabase = createClient(supabaseUrl, supabaseKey, {
      global: { headers: { Authorization: authHeader } }
    });

    // Get WordPress site credentials
    const { data: site, error: siteError } = await supabase
      .from('wordpress_sites')
      .select('*')
      .eq('id', siteId)
      .single();

    if (siteError || !site) {
      console.error('Site not found:', siteError);
      return new Response(
        JSON.stringify({ error: 'WordPress site not found' }),
        { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Ensure URL has protocol
    let siteUrl = site.site_url;
    if (!siteUrl.startsWith('http://') && !siteUrl.startsWith('https://')) {
      siteUrl = `https://${siteUrl}`;
    }
    const wpUrl = siteUrl.endsWith('/') ? siteUrl : `${siteUrl}/`;
    const credentials = btoa(`${site.username}:${site.application_password}`);
    
    const existingPosts: ExistingPost[] = [];
    const checkedTopics: string[] = [];
    
    // Check each topic against WordPress
    for (const topicName of topicNames) {
      try {
        // Search WordPress posts by title
        const searchUrl = `${wpUrl}wp-json/wp/v2/posts?search=${encodeURIComponent(topicName)}&per_page=100&status=publish,draft,pending,private`;
        console.log(`Searching WordPress: ${searchUrl}`);
        
        const response = await fetch(searchUrl, {
          headers: {
            'Authorization': `Basic ${credentials}`,
          }
        });

        if (!response.ok) {
          console.error(`WordPress API error for "${topicName}": ${response.status}`);
          continue;
        }

        const posts = await response.json();
        
        if (!Array.isArray(posts)) {
          console.error(`Unexpected response for "${topicName}":`, posts);
          continue;
        }

        // Helpers
        const stopWords = new Set(['best', 'for', 'the', 'with', 'and', 'in', 'on', 'of', 'to', 'a', 'an', 'is', 'it', 'by', 'no', 'vs', 'or', 'at', 'its', 'your', 'my', 'top']);
        const slugify = (str: string): string => str.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
        const normalize = (str: string): string => str.replace(/&#\d+;/g, ' ').replace(/<[^>]*>/g, '').toLowerCase().replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, ' ').trim();
        const topicSlug = slugify(topicName);
        const topicNorm = normalize(topicName);

        for (const post of posts) {
          // 1. Exact slug match
          if (post.slug === topicSlug) {
            existingPosts.push({ topicName, postTitle: post.title?.rendered || '', postId: post.id });
            break;
          }
          // 2. Substring match
          const titleNorm = normalize(post.title?.rendered || '');
          if (titleNorm.includes(topicNorm) || topicNorm.includes(titleNorm)) {
            existingPosts.push({ topicName, postTitle: post.title?.rendered || '', postId: post.id });
            break;
          }
          // 3. 95% significant word match
          const topicWords = topicNorm.split(' ').filter(w => w.length > 1 && !stopWords.has(w));
          if (topicWords.length >= 2) {
            const titleWords = new Set(titleNorm.split(' '));
            const matchCount = topicWords.filter(w => titleWords.has(w)).length;
            if (matchCount / topicWords.length >= 0.95) {
              existingPosts.push({ topicName, postTitle: post.title?.rendered || '', postId: post.id });
              break;
            }
          }
        }
        
        checkedTopics.push(topicName);
      } catch (error) {
        console.error(`Error checking topic "${topicName}":`, error);
      }
    }

    console.log(`Found ${existingPosts.length} existing posts out of ${topicNames.length} topics`);

    return new Response(
      JSON.stringify({
        existingPosts,
        checkedCount: checkedTopics.length,
        totalTopics: topicNames.length
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error) {
    console.error('Error in check-wordpress-posts:', error);
    return new Response(
      JSON.stringify({ error: error instanceof Error ? error.message : 'Unknown error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
