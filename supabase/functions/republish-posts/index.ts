import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
};

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabase = createClient(supabaseUrl, serviceRoleKey);

    const { postIds, siteId, jobId }: { postIds: string[]; siteId: string; jobId: string } = await req.json();

    if (!postIds?.length || !siteId || !jobId) {
      return new Response(
        JSON.stringify({ success: false, error: 'Missing postIds, siteId, or jobId' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    console.log(`Republishing ${postIds.length} posts to site ${siteId} for job ${jobId}`);

    // Fetch WordPress site credentials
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

    // Build WordPress API URL
    let wpUrl = site.site_url.trim();
    if (!wpUrl.startsWith('http://') && !wpUrl.startsWith('https://')) {
      wpUrl = 'https://' + wpUrl;
    }
    if (!wpUrl.endsWith('/')) wpUrl += '/';
    const wpApiUrl = `${wpUrl}wp-json/wp/v2/posts`;
    const credentials = btoa(`${site.username}:${site.application_password}`);

    // Fetch editors for round-robin assignment
    let editorIds: number[] = [];
    try {
      const editorsResponse = await fetch(`${wpUrl}wp-json/wp/v2/users?roles=editor&per_page=100`, {
        headers: { 'Authorization': `Basic ${credentials}` }
      });
      if (editorsResponse.ok) {
        const editors = await editorsResponse.json();
        if (Array.isArray(editors)) {
          editorIds = editors.map((e: any) => e.id);
        }
      }
    } catch (e) {
      console.error('Error fetching editors:', e);
    }

    // Fetch all posts to republish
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

    // Fetch current job to update completed_posts
    const { data: job } = await supabase
      .from('bulk_generation_jobs')
      .select('completed_posts')
      .eq('id', jobId)
      .single();

    const completedPosts: any[] = Array.isArray(job?.completed_posts) ? [...job.completed_posts] : [];
    const results: { postId: string; success: boolean; error?: string }[] = [];

    for (let i = 0; i < posts.length; i++) {
      const post = posts[i];
      console.log(`Republishing [${i + 1}/${posts.length}]: "${post.title}"`);

      // Upload featured image to WordPress media library
      let wpMediaId: number | null = null;
      if (post.featured_image_url) {
        try {
          let imgBlob: Blob;
          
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
            console.log(`Uploaded featured image as WP media ID: ${wpMediaId}`);
          }
        } catch (imgErr) {
          console.error('Error uploading featured image:', imgErr);
        }
      }

      const wpPostData: any = {
        title: post.title,
        content: post.content || '',
        excerpt: post.excerpt || '',
        status: 'publish',
      };
      
      if (wpMediaId) {
        wpPostData.featured_media = wpMediaId;
      }

      if (editorIds.length > 0) {
        wpPostData.author = editorIds[i % editorIds.length];
      }

      // Retry logic (up to 2 retries)
      const WP_MAX_RETRIES = 2;
      let wpResponse: Response | null = null;
      let wpResponseText = '';
      let wpLastError: Error | null = null;

      for (let attempt = 0; attempt <= WP_MAX_RETRIES; attempt++) {
        try {
          if (attempt > 0) {
            console.log(`Retry ${attempt}/${WP_MAX_RETRIES} for "${post.title}"...`);
            await new Promise(r => setTimeout(r, 3000));
          }
          wpResponse = await fetch(wpApiUrl, {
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
          console.error(`Attempt ${attempt + 1} failed:`, wpLastError.message);
        }
      }

      if (wpLastError || !wpResponse) {
        const errorMsg = wpLastError?.message || 'WordPress publish failed after retries';
        results.push({ postId: post.id, success: false, error: errorMsg });
        continue;
      }

      if (wpResponse.ok) {
        // HTML response check
        if (wpResponseText.trimStart().startsWith('<')) {
          const errorMsg = 'WordPress returned HTML instead of JSON — check security plugins or WAF settings';
          console.error(errorMsg);
          results.push({ postId: post.id, success: false, error: errorMsg });
          continue;
        }

        const wpResult = JSON.parse(wpResponseText);
        console.log(`Published "${post.title}" as WP post ${wpResult.id}`);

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

        // Update job's completed_posts entry
        const entryIndex = completedPosts.findIndex((p: any) => p.postId === post.id);
        if (entryIndex !== -1) {
          completedPosts[entryIndex] = {
            ...completedPosts[entryIndex],
            published: true,
            wordpressPostId: wpResult.id,
            error: undefined,
          };
        }

        results.push({ postId: post.id, success: true });
      } else {
        const errorMsg = `WordPress error: ${wpResponse.status}`;
        console.error(`${errorMsg} — ${wpResponseText}`);
        results.push({ postId: post.id, success: false, error: errorMsg });
      }

      // Small delay between posts
      if (i < posts.length - 1) {
        await new Promise(r => setTimeout(r, 500));
      }
    }

    // Update job's completed_posts in database
    await supabase
      .from('bulk_generation_jobs')
      .update({ completed_posts: completedPosts })
      .eq('id', jobId);

    const successCount = results.filter(r => r.success).length;
    const failCount = results.filter(r => !r.success).length;
    console.log(`Republish complete: ${successCount} succeeded, ${failCount} failed`);

    return new Response(
      JSON.stringify({ success: true, results, successCount, failCount }),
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
