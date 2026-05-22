import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function stripAsterisks(s: string | null | undefined): string {
  if (!s) return s || '';
  return s.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/\*([^*\n]+)\*/g, '$1').replace(/\*/g, '');
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const supabase = createClient(supabaseUrl, serviceRoleKey);

  const results = { checked: 0, repaired: 0, skipped: 0, errors: [] as Array<{ id: string; title: string; error: string }> };

  try {
    let body: any = {};
    try { body = await req.json(); } catch { /* GET-style call */ }
    const dryRun = body?.dryRun === true;
    const limit = Math.min(Math.max(Number(body?.limit) || 25, 1), 100);

    // Find listicles published with "Top 0 " in the body (or matching brokenness pattern).
    const { data: brokenPosts, error: queryErr } = await supabase
      .from('posts')
      .select('id, title, content, site_id, template_id, wordpress_post_id, ai_provider, ai_model, keywords')
      .eq('status', 'published')
      .not('wordpress_post_id', 'is', null)
      .or('content.ilike.%Top 0 %,content.ilike.% 0 items%')
      .order('created_at', { ascending: false })
      .limit(limit);

    if (queryErr) throw new Error(`Query failed: ${queryErr.message}`);
    results.checked = brokenPosts?.length || 0;

    if (!brokenPosts || brokenPosts.length === 0) {
      return new Response(JSON.stringify({ success: true, message: 'No broken listicles found.', ...results }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    if (dryRun) {
      return new Response(JSON.stringify({
        success: true,
        dryRun: true,
        ...results,
        candidates: brokenPosts.map(p => ({ id: p.id, title: p.title, wp_id: p.wordpress_post_id })),
      }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    for (const post of brokenPosts) {
      try {
        if (!post.template_id || !post.site_id || !post.wordpress_post_id) {
          results.skipped++;
          results.errors.push({ id: post.id, title: post.title, error: 'Missing template/site/wp id' });
          continue;
        }

        // Load template + site
        const [{ data: template }, { data: site }] = await Promise.all([
          supabase.from('content_templates').select('*').eq('id', post.template_id).single(),
          supabase.from('wordpress_sites').select('*').eq('id', post.site_id).single(),
        ]);

        if (!template || !site) {
          results.skipped++;
          results.errors.push({ id: post.id, title: post.title, error: 'Template or site not found' });
          continue;
        }

        // Load openai keys for this user (in case the provider was openai)
        let openaiApiKeys: string[] = [];
        const { data: ai } = await supabase.from('ai_settings').select('openai_api_keys').limit(1).single();
        if (ai?.openai_api_keys) openaiApiKeys = ai.openai_api_keys;

        console.log(`Repairing post ${post.id} "${post.title}" (WP id ${post.wordpress_post_id})...`);

        const genResp = await fetch(`${supabaseUrl}/functions/v1/generate-post`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${serviceRoleKey}` },
          body: JSON.stringify({
            topic: post.title,
            keywords: post.keywords || [],
            itemCount: template.item_count || 10,
            introPrompt: template.intro_prompt || '',
            productPrompt: template.product_prompt || '',
            contentPrompt: template.content_prompt || '',
            section1Prompt: template.section_1_prompt || '',
            section2Prompt: template.section_2_prompt || '',
            headingPrompt: template.heading_prompt || '',
            recipePrompt: template.recipe_prompt || '',
            conclusionPrompt: template.conclusion_prompt || '',
            themeColor: template.theme_color || '',
            fontFamily: template.font_family || '',
            templateType: template.type || 'listicle',
            tone: template.tone || 'friendly',
            includeImages: template.include_images ?? true,
            includeAffiliateLinks: template.include_affiliate_links ?? true,
            amazonAffiliateTag: site.amazon_affiliate_tag || '',
            customTopImageUrl: template.custom_top_image_url || '',
            jokePrompt: template.joke_prompt || '',
            aiProvider: post.ai_provider || 'mistral',
            aiModel: post.ai_model || 'mistral-large-2512',
            openaiApiKeys,
          }),
        });

        if (!genResp.ok) {
          const txt = await genResp.text();
          throw new Error(`generate-post ${genResp.status}: ${txt.substring(0, 200)}`);
        }
        const genResult = await genResp.json();
        if (!genResult.success) throw new Error(genResult.error || 'Generation failed');

        const newContent = stripAsterisks(genResult.content || '');
        const newTitle = genResult.title || post.title;
        const newExcerpt = stripAsterisks(genResult.excerpt || '');

        // Safety: still empty? skip.
        if (/Top\s+0\s+/i.test(newContent) || newContent.length < 500) {
          results.skipped++;
          results.errors.push({ id: post.id, title: post.title, error: 'Regen still empty/short' });
          continue;
        }

        // PUT update the existing WordPress post
        let wpUrl = site.site_url.trim();
        if (!/^https?:\/\//.test(wpUrl)) wpUrl = 'https://' + wpUrl;
        if (!wpUrl.endsWith('/')) wpUrl += '/';
        const credentials = btoa(`${site.username}:${site.application_password}`);

        const wpResp = await fetch(`${wpUrl}wp-json/wp/v2/posts/${post.wordpress_post_id}`, {
          method: 'POST', // WP REST API accepts POST for update too
          headers: {
            'Authorization': `Basic ${credentials}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            title: newTitle,
            content: newContent,
            excerpt: newExcerpt,
          }),
        });

        if (!wpResp.ok) {
          const txt = await wpResp.text();
          throw new Error(`WP update ${wpResp.status}: ${txt.substring(0, 200)}`);
        }

        await supabase.from('posts').update({
          title: newTitle,
          content: newContent,
          excerpt: newExcerpt,
          updated_at: new Date().toISOString(),
          error: null,
        }).eq('id', post.id);

        results.repaired++;
        console.log(`✅ Repaired "${post.title}" (WP id ${post.wordpress_post_id})`);

        // PA-API courtesy pause between posts
        await new Promise(r => setTimeout(r, 1500));
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        console.error(`Failed to repair ${post.id} "${post.title}":`, msg);
        results.errors.push({ id: post.id, title: post.title, error: msg });
      }
    }

    return new Response(JSON.stringify({ success: true, ...results }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    console.error('repair-empty-listicles failed:', msg);
    return new Response(JSON.stringify({ success: false, error: msg, ...results }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  }
});
