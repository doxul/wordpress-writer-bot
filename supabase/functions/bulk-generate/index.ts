import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

declare const EdgeRuntime: {
  waitUntil(promise: Promise<unknown>): void;
};

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

// Maximum time to run before self-continuing (50 seconds to leave buffer before wall clock)
const MAX_EXECUTION_TIME = 50000;
// Maximum topics to process per invocation
const MAX_TOPICS_PER_RUN = 12;
// Timeout for generate-post calls (5 minutes = 300000ms)
const GENERATE_POST_TIMEOUT = 300000;
// Maximum retries per topic
const MAX_RETRIES = 1;
// Number of topics to process in parallel
const PARALLEL_BATCH_SIZE = 3;

interface BulkGenerateRequest {
  jobId: string;
}

interface TopicItem {
  name: string;
  keywords: string[];
}

// Time threshold for considering a job as stuck (10 minutes)
const STUCK_JOB_THRESHOLD_MINUTES = 10;

async function recoverStuckJobs(supabase: any, supabaseUrl: string, anonKey: string) {
  try {
    // Find jobs that are stuck in 'running' status for more than 10 minutes
    const stuckThreshold = new Date(Date.now() - STUCK_JOB_THRESHOLD_MINUTES * 60 * 1000).toISOString();
    
    const { data: stuckJobs, error } = await supabase
      .from('bulk_generation_jobs')
      .select('id, updated_at, current_index, total_count')
      .eq('status', 'running')
      .lt('updated_at', stuckThreshold);
    
    if (error) {
      console.error('Error checking for stuck jobs:', error);
      return;
    }
    
    if (!stuckJobs || stuckJobs.length === 0) {
      return;
    }
    
    console.log(`Found ${stuckJobs.length} stuck job(s), recovering...`);
    
    for (const stuckJob of stuckJobs) {
      console.log(`Recovering stuck job ${stuckJob.id} (last updated: ${stuckJob.updated_at}, progress: ${stuckJob.current_index}/${stuckJob.total_count})`);
      
      // Reset job status to 'pending' so it can be claimed again
      const { error: updateError } = await supabase
        .from('bulk_generation_jobs')
        .update({ 
          status: 'pending', 
          updated_at: new Date().toISOString() 
        })
        .eq('id', stuckJob.id)
        .eq('status', 'running'); // Only update if still running (prevent race)
      
      if (updateError) {
        console.error(`Failed to recover stuck job ${stuckJob.id}:`, updateError);
        continue;
      }
      
      console.log(`Successfully recovered stuck job ${stuckJob.id}, triggering continuation...`);
      
      // Trigger the job to continue processing
      selfContinue(stuckJob.id, supabaseUrl, anonKey);
    }
  } catch (err) {
    console.error('Error in recoverStuckJobs:', err);
  }
}

async function selfContinue(jobId: string, supabaseUrl: string, anonKey: string) {
  console.log(`Self-continuing job ${jobId}...`);
  try {
    // Use apikey header for function invocation (no JWT verification needed)
    const response = await fetch(`${supabaseUrl}/functions/v1/bulk-generate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'apikey': anonKey,
      },
      body: JSON.stringify({ jobId }),
    });
    console.log(`Self-continue response status: ${response.status}`);
    if (!response.ok) {
      const text = await response.text();
      console.error(`Self-continue error: ${text}`);
    }
  } catch (error) {
    console.error('Failed to self-continue:', error);
  }
}

async function processJob(jobId: string, supabaseUrl: string, serviceRoleKey: string, anonKey: string) {
  const startTime = Date.now();
  const supabase = createClient(supabaseUrl, serviceRoleKey);
  
  console.log(`Starting background processing for job: ${jobId}`);
  
  // Get the job with retry logic
  let job: any = null;
  let jobError = null;
  const maxJobRetries = 3;
  
  for (let retry = 0; retry < maxJobRetries; retry++) {
    if (retry > 0) {
      console.log(`Retrying job fetch (attempt ${retry + 1}/${maxJobRetries})...`);
      await new Promise(resolve => setTimeout(resolve, 2000 * retry)); // Exponential backoff
    }
    
    try {
      const result = await supabase
        .from('bulk_generation_jobs')
        .select('*')
        .eq('id', jobId)
        .single();
      
      if (result.data) {
        job = result.data;
        jobError = null;
        break;
      }
      jobError = result.error;
    } catch (err) {
      jobError = err;
      console.error(`Job fetch attempt ${retry + 1} failed:`, err);
    }
  }
  
  if (jobError || !job) {
    console.error('Failed to fetch job after all retries:', jobError);
    // Try to self-continue after a delay - the job might still be valid
    await new Promise(resolve => setTimeout(resolve, 5000));
    selfContinue(jobId, supabaseUrl, anonKey);
    return;
  }
  
  // CRITICAL: Only process jobs that are in 'pending' status
  // 'paused' and 'cancelled' jobs should NOT be automatically resumed
  if (job.status === 'completed' || job.status === 'cancelled' || job.status === 'paused') {
    console.log(`Job ${jobId} is ${job.status}, not processing (paused/cancelled jobs require manual resume)`);
    return;
  }
  
  // CRITICAL: Use atomic update to claim the job and prevent race conditions
  // Only update to 'running' if the status is still 'pending' (NOT paused - that requires manual resume)
  const { data: claimResult, error: claimError } = await supabase
    .from('bulk_generation_jobs')
    .update({ status: 'running', updated_at: new Date().toISOString() })
    .eq('id', jobId)
    .eq('status', 'pending') // ONLY claim pending jobs - paused jobs need manual resume
    .select('id')
    .maybeSingle();
  
  if (claimError) {
    console.error(`Failed to claim job ${jobId}:`, claimError);
    return;
  }
  
  if (!claimResult) {
    // Job is already running by another invocation, or status changed to paused/cancelled
    console.log(`Job ${jobId} could not be claimed (current status: ${job.status}), skipping`);
    return;
  }
  
  console.log(`Successfully claimed job ${jobId} for processing`);
  
  const topics = job.topics as TopicItem[];
  const completedPosts: any[] = job.completed_posts || [];
  const failedPosts: any[] = job.failed_posts || [];
  let currentIndex = job.current_index || 0;
  
  console.log(`Job ${jobId}: Starting from index ${currentIndex}, total topics: ${topics.length}`);
  
  // Check if already done
  if (currentIndex >= topics.length) {
    console.log(`Job ${jobId} already processed all topics`);
    await supabase
      .from('bulk_generation_jobs')
      .update({ status: 'completed' })
      .eq('id', jobId);
    return;
  }
  
  // Get site info for publishing
  let siteInfo: { site_url: string; username: string; application_password: string; amazon_affiliate_tag: string | null } | null = null;
  let editorIds: number[] = [];
  
  if (job.site_id) {
    const { data: site } = await supabase
      .from('wordpress_sites')
      .select('*')
      .eq('id', job.site_id)
      .single();
    siteInfo = site;
    
    // Fetch WordPress editors for author assignment
    if (site && job.auto_publish) {
      try {
        let wpUrl = site.site_url.trim();
        if (!wpUrl.startsWith('http://') && !wpUrl.startsWith('https://')) {
          wpUrl = 'https://' + wpUrl;
        }
        if (!wpUrl.endsWith('/')) wpUrl += '/';
        
        const credentials = btoa(`${site.username}:${site.application_password}`);
        
        // Fetch users with editor role (excludes admins)
        const editorsResponse = await fetch(`${wpUrl}wp-json/wp/v2/users?roles=editor&per_page=100`, {
          headers: { 'Authorization': `Basic ${credentials}` }
        });
        
        if (editorsResponse.ok) {
          const editors = await editorsResponse.json();
          if (Array.isArray(editors) && editors.length > 0) {
            editorIds = editors.map((e: any) => e.id);
            console.log(`Found ${editorIds.length} editor(s) for post assignment: ${editorIds.join(', ')}`);
          } else {
            console.log('No editors found on WordPress site, posts will use default author');
          }
        } else {
          console.warn('Failed to fetch WordPress editors:', editorsResponse.status);
        }
      } catch (error) {
        console.error('Error fetching WordPress editors:', error);
      }
    }
  }
  
  // Get template info
  const { data: templates } = await supabase
    .from('content_templates')
    .select('*')
    .eq('user_id', job.user_id);
  
  // Find template - check cloud templates first, then use defaults
  let template = templates?.find(t => t.id === job.template_id);
  
  // Default template configs
  const defaultTemplates: Record<string, any> = {
    'default-listicle': {
      type: 'listicle',
      item_count: 10,
      include_images: true,
      include_affiliate_links: true,
      tone: 'friendly',
      intro_prompt: 'write 2 intro paragraphs on {{TOPIC}} Be straight forward and dont use any idioms or scenarios. Never use AI dashes or out long double hyphens or em dashes or double asterisks or stupid cheesy AI communication points or inverted commas and answer like a human in an actual conversation, not an LLM. Write like you are a 40 year old American blog mom and blog writer and strictly do not go above 200 words total.',
      product_prompt: 'Write 2 small paragraphs about {{PRODUCT_TITLE}} in the context of {{TOPIC}}. Do not say the phrase "the product". Be straight forward and dont use any idioms or scenarios. Never use AI dashes or long double hyphens or em-dashes or double asterisks or stupid cheesy AI communication points or inverted commas and answer like a human in an actual conversation, not an LLM. Do not link to or mention any sources just output the text only without any external links. Do not mention the numbers or versions when it comes to mentioning product names. Write like you are a 40 year old American blog writer. Strictly do not go above 75 words total and just go straight into defining the benefits and usefulness of {{PRODUCT_TITLE}} in the context of {{TOPIC}}.',
    },
    'default-article': {
      type: 'article',
      item_count: 0,
      include_images: false,
      include_affiliate_links: false,
      tone: 'friendly',
      content_prompt: `Act as a skilled content writer who is proficient in SEO writing and has excellent English language skills. To get started, please create two tables. The first table should contain an outline of the article, and the second table should contain the article itself. Please use Markdown language to bold the heading of the second table.
Before writing the article, please compose an outline that includes at least 10 headings and subheadings (including H1, H2, H3, and H4 headings). Then, proceed to write the article based on the outline step-by-step. The article should be 1500 words long, unique, SEO-optimized, and human-written in English. It should cover the given topic and include at least 10 headings and subheadings (including H1, H2, H3, and H4 headings). Please compose the article in your own words, avoiding copying and pasting from other sources.
When producing content, please consider complexity and burstiness, striving to achieve high levels of both without sacrificing specificity or context. Use paragraphs that fully engage the reader, and write in a conversational style that is human-like. This means employing an informal tone, utilizing personal pronouns, keeping it simple, engaging the reader, utilizing the active voice, keeping it brief, asking rhetorical questions, and incorporating analogies and metaphors. Please end the article with a conclusion paragraph and 5 unique FAQs after the conclusion. Additionally, remember to bold the title and all headings of the article and use appropriate headings for H tags.
Now, please write an article on {{TOPIC}} and out put the text with complete HTML with h1,h2 etc tags ready to be published to a website. Give the headings h2 tags and subheadings h3 tags and so forth. Do not output table one with outline just out put table two with proper html.`,
    },
  };
  
  if (!template && job.template_id.startsWith('default-')) {
    template = defaultTemplates[job.template_id];
  }
  
  if (!template) {
    console.error('Template not found:', job.template_id);
    await supabase
      .from('bulk_generation_jobs')
      .update({ status: 'failed', error: 'Template not found' })
      .eq('id', jobId);
    return;
  }
  
  let topicsProcessedThisRun = 0;
  
  // Helper function to process a single topic
  async function processSingleTopic(topicIndex: number, topic: TopicItem): Promise<{ success: boolean; result?: any; error?: string }> {
    console.log(`Processing topic ${topicIndex + 1}/${topics.length}: ${topic.name}`);
    console.log(`Template type: ${template.type}, has content_prompt: ${!!template.content_prompt}`);
    
    try {
      let generateResult;
      let lastError: Error | null = null;
      
      // Retry loop - try up to MAX_RETRIES + 1 times
      for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
        if (attempt > 0) {
          console.log(`Retrying topic "${topic.name}" (attempt ${attempt + 1}/${MAX_RETRIES + 1})...`);
          await new Promise(resolve => setTimeout(resolve, 3000));
        }
        
        try {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => {
            controller.abort();
            console.log(`Topic "${topic.name}" timed out after ${GENERATE_POST_TIMEOUT / 60000} minutes (attempt ${attempt + 1})`);
          }, GENERATE_POST_TIMEOUT);
          
          try {
            const generateResponse = await fetch(`${supabaseUrl}/functions/v1/generate-post`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${serviceRoleKey}`,
              },
              body: JSON.stringify({
                topic: topic.name,
                keywords: topic.keywords || [],
                itemCount: template.item_count || 10,
                introPrompt: template.intro_prompt || '',
                productPrompt: template.product_prompt || '',
                contentPrompt: template.content_prompt || '',
                templateType: template.type || 'listicle',
                tone: template.tone || 'friendly',
                includeImages: template.include_images ?? true,
                includeAffiliateLinks: template.include_affiliate_links ?? true,
                amazonAffiliateTag: siteInfo?.amazon_affiliate_tag || '',
              }),
              signal: controller.signal,
            });
            
            clearTimeout(timeoutId);
            
            if (!generateResponse.ok) {
              const errorText = await generateResponse.text();
              throw new Error(`Generate-post returned ${generateResponse.status}: ${errorText.substring(0, 200)}`);
            }
            
            generateResult = await generateResponse.json();
          } catch (fetchError) {
            clearTimeout(timeoutId);
            if (fetchError instanceof Error && fetchError.name === 'AbortError') {
              throw new Error(`Generation timed out after ${GENERATE_POST_TIMEOUT / 60000} minutes`);
            }
            throw fetchError;
          }
          
          if (!generateResult.success) {
            throw new Error(generateResult.error || 'Generation failed');
          }
          
          lastError = null;
          break;
          
        } catch (attemptError) {
          lastError = attemptError instanceof Error ? attemptError : new Error('Unknown error');
          console.error(`Attempt ${attempt + 1} failed for topic "${topic.name}":`, lastError.message);
          
          if (attempt === MAX_RETRIES) {
            console.log(`All ${MAX_RETRIES + 1} attempts failed for topic "${topic.name}"`);
          }
        }
      }
      
      if (lastError) {
        throw lastError;
      }
      
      return { success: true, result: generateResult };
      
    } catch (error) {
      console.error(`Error generating topic "${topic.name}":`, error);
      return { 
        success: false, 
        error: error instanceof Error ? error.message : 'Unknown error' 
      };
    }
  }
  
  // Helper function to save and optionally publish a post
  async function saveAndPublishPost(
    topicIndex: number, 
    topic: TopicItem, 
    generateResult: any
  ): Promise<{ success: boolean; completedPost?: any; failedPost?: any }> {
    try {
      const postKeywords = generateResult.keywords || topic.keywords || [];
      const postTags = generateResult.tags || [];
      
      // CRITICAL: Check if a post with this exact title already exists in our DB to prevent duplicates
      const { data: existingPosts } = await supabase
        .from('posts')
        .select('id, title')
        .eq('user_id', job.user_id)
        .eq('site_id', job.site_id)
        .ilike('title', generateResult.title);
      
      if (existingPosts && existingPosts.length > 0) {
        console.log(`SKIPPING DB SAVE: Post with title "${generateResult.title}" already exists in database (ID: ${existingPosts[0].id})`);
        return {
          success: true,
          completedPost: {
            topic: topic.name,
            skipped: true,
            reason: 'Already exists in database',
            existingPostId: existingPosts[0].id,
          }
        };
      }
      
      const { data: savedPost, error: saveError } = await supabase
        .from('posts')
        .insert({
          user_id: job.user_id,
          title: generateResult.title,
          content: generateResult.content,
          excerpt: generateResult.excerpt,
          keywords: postKeywords,
          status: job.auto_publish ? 'ready' : 'draft',
          ai_provider: 'mistral',
          ai_model: 'ministral-3b-2512',
          site_id: job.site_id,
          template_id: job.template_id.startsWith('default-') ? null : job.template_id,
        })
        .select()
        .single();
      
      if (saveError) {
        throw new Error(`Failed to save post: ${saveError.message}`);
      }
      
      // If auto-publish is enabled, publish to WordPress directly
      if (job.auto_publish && siteInfo && savedPost) {
        try {
          const scheduleIntervalHours = job.schedule_interval_hours || 0;
          const scheduleFirstImmediate = job.schedule_first_immediate ?? true;
          
          const isFirstPost = topicIndex === 0;
          const shouldSchedule = scheduleIntervalHours > 0 && (!isFirstPost || !scheduleFirstImmediate);
          
          let scheduledDate: Date | null = null;
          let wpPostStatus = 'publish';
          
          if (shouldSchedule) {
            const hoursFromNow = isFirstPost ? 0 : topicIndex * scheduleIntervalHours;
            scheduledDate = new Date(Date.now() + hoursFromNow * 60 * 60 * 1000);
            wpPostStatus = 'future';
            console.log(`Scheduling post for: ${scheduledDate.toISOString()} (${hoursFromNow} hours from now)`);
          } else {
            console.log(`Publishing post immediately to WordPress: ${siteInfo.site_url}`);
          }
          
          let wpUrl = siteInfo.site_url.trim();
          if (!wpUrl.startsWith('http://') && !wpUrl.startsWith('https://')) {
            wpUrl = 'https://' + wpUrl;
          }
          if (!wpUrl.endsWith('/')) wpUrl += '/';
          const wpApiUrl = `${wpUrl}wp-json/wp/v2/posts`;
          
          const credentials = btoa(`${siteInfo.username}:${siteInfo.application_password}`);
          
          // Get or create tags in WordPress
          let tagIds: number[] = [];
          const tagsToCreate = [...postTags, ...postKeywords].slice(0, 5);
          
          if (tagsToCreate.length > 0) {
            console.log(`Processing ${tagsToCreate.length} tags for WordPress in parallel`);
            
            // Process all tags in parallel for much faster execution
            const tagPromises = tagsToCreate.map(async (tagName) => {
              try {
                const searchResponse = await fetch(`${wpUrl}wp-json/wp/v2/tags?search=${encodeURIComponent(tagName)}`, {
                  headers: { 'Authorization': `Basic ${credentials}` }
                });
                const existingTags = await searchResponse.json();
                
                const exactMatch = Array.isArray(existingTags) 
                  ? existingTags.find((t: any) => t.name.toLowerCase() === tagName.toLowerCase())
                  : null;
                
                if (exactMatch) {
                  console.log(`Found existing tag: ${tagName} (ID: ${exactMatch.id})`);
                  return exactMatch.id;
                } else {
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
                    console.log(`Created new tag: ${tagName} (ID: ${newTag.id})`);
                    return newTag.id;
                  }
                }
                return null;
              } catch (tagError) {
                console.error(`Error processing tag "${tagName}":`, tagError);
                return null;
              }
            });
            
            const tagResults = await Promise.all(tagPromises);
            tagIds = tagResults.filter((id): id is number => id !== null);
            console.log(`Resolved ${tagIds.length} tags in parallel`);
          }
          
          const wpPostData: any = {
            title: savedPost.title,
            content: savedPost.content,
            excerpt: savedPost.excerpt || '',
            status: wpPostStatus,
          };
          
          if (editorIds.length > 0) {
            const editorIndex = topicIndex % editorIds.length;
            wpPostData.author = editorIds[editorIndex];
            console.log(`Assigning post to editor ID ${editorIds[editorIndex]} (editor ${editorIndex + 1} of ${editorIds.length})`);
          }
          
          if (scheduledDate && wpPostStatus === 'future') {
            wpPostData.date = scheduledDate.toISOString();
          }
          
          if (tagIds.length > 0) {
            wpPostData.tags = tagIds;
            console.log(`Adding ${tagIds.length} tags to WordPress post`);
          }
          
          console.log(`Sending to WordPress API: ${wpApiUrl}`);
          
          const wpResponse = await fetch(wpApiUrl, {
            method: 'POST',
            headers: {
              'Authorization': `Basic ${credentials}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(wpPostData),
          });
          
          const wpResponseText = await wpResponse.text();
          console.log(`WordPress response status: ${wpResponse.status}`);
          
          if (wpResponse.ok) {
            const wpResult = JSON.parse(wpResponseText);
            console.log(`WordPress post created with ID: ${wpResult.id}, status: ${wpPostStatus}`);
            
            const postStatus = wpPostStatus === 'future' ? 'scheduled' : 'published';
            const updateData: any = { 
              status: postStatus,
              wordpress_post_id: wpResult.id,
            };
            
            if (wpPostStatus === 'future' && scheduledDate) {
              updateData.scheduled_time = scheduledDate.toISOString();
            } else {
              updateData.published_at = new Date().toISOString();
            }
            
            await supabase
              .from('posts')
              .update(updateData)
              .eq('id', savedPost.id);
            
            return {
              success: true,
              completedPost: {
                topic: topic.name,
                postId: savedPost.id,
                wordpressPostId: wpResult.id,
                published: wpPostStatus === 'publish',
                scheduled: wpPostStatus === 'future',
                scheduledFor: scheduledDate?.toISOString(),
              }
            };
          } else {
            console.error(`WordPress API error: ${wpResponseText}`);
            await supabase
              .from('posts')
              .update({ status: 'error', error: `WordPress error: ${wpResponse.status}` })
              .eq('id', savedPost.id);
            
            return {
              success: true,
              completedPost: {
                topic: topic.name,
                postId: savedPost.id,
                published: false,
                error: `WordPress error: ${wpResponse.status}`,
              }
            };
          }
        } catch (publishError) {
          console.error('Publish error:', publishError);
          await supabase
            .from('posts')
            .update({ status: 'error', error: publishError instanceof Error ? publishError.message : 'Publish failed' })
            .eq('id', savedPost.id);
          
          return {
            success: true,
            completedPost: {
              topic: topic.name,
              postId: savedPost.id,
              published: false,
              error: publishError instanceof Error ? publishError.message : 'Publish failed',
            }
          };
        }
      } else {
        return {
          success: true,
          completedPost: {
            topic: topic.name,
            postId: savedPost.id,
            published: false,
          }
        };
      }
    } catch (error) {
      console.error(`Error saving post for topic "${topic.name}":`, error);
      return {
        success: false,
        failedPost: {
          topic: topic.name,
          error: error instanceof Error ? error.message : 'Unknown error',
        }
      };
    }
  }
  
  // Process topics in parallel batches
  for (let batchStart = currentIndex; batchStart < topics.length; batchStart += PARALLEL_BATCH_SIZE) {
    // Check if we should self-continue (time or batch limit reached)
    const elapsedTime = Date.now() - startTime;
    if (elapsedTime > MAX_EXECUTION_TIME || topicsProcessedThisRun >= MAX_TOPICS_PER_RUN) {
      console.log(`Time/batch limit reached (${elapsedTime}ms, ${topicsProcessedThisRun} topics). Checking status before self-continue...`);
      
      // CRITICAL: Check current status before self-continuing - user may have paused/cancelled
      const { data: checkJob } = await supabase
        .from('bulk_generation_jobs')
        .select('status')
        .eq('id', jobId)
        .single();
      
      if (checkJob?.status === 'cancelled') {
        console.log(`Job ${jobId} was cancelled during processing, stopping without self-continue`);
        return;
      }
      
      if (checkJob?.status === 'paused') {
        console.log(`Job ${jobId} was paused during processing, saving progress and stopping`);
        await supabase
          .from('bulk_generation_jobs')
          .update({
            current_index: batchStart,
            completed_posts: completedPosts,
            failed_posts: failedPosts,
          })
          .eq('id', jobId);
        return;
      }
      
      // Only set to pending and self-continue if job is still running
      await supabase
        .from('bulk_generation_jobs')
        .update({
          status: 'pending', // Release the lock so next invocation can claim it
          current_index: batchStart,
          completed_posts: completedPosts,
          failed_posts: failedPosts,
        })
        .eq('id', jobId)
        .eq('status', 'running'); // Only update if still running (prevents overwriting paused/cancelled)
      
      // Small delay to ensure DB update is committed before next invocation tries to claim
      await new Promise(resolve => setTimeout(resolve, 500));
      
      await selfContinue(jobId, supabaseUrl, anonKey);
      return;
    }
    
    // Check if job was cancelled or paused
    const { data: currentJob } = await supabase
      .from('bulk_generation_jobs')
      .select('status')
      .eq('id', jobId)
      .single();
    
    if (currentJob?.status === 'cancelled') {
      console.log(`Job ${jobId} was cancelled, stopping`);
      return;
    }
    
    if (currentJob?.status === 'paused') {
      console.log(`Job ${jobId} was paused at index ${batchStart}, saving progress and stopping`);
      await supabase
        .from('bulk_generation_jobs')
        .update({
          current_index: batchStart,
          completed_posts: completedPosts,
          failed_posts: failedPosts,
        })
        .eq('id', jobId);
      return;
    }
    
    // Get the batch of topics to process in parallel
    const batchEnd = Math.min(batchStart + PARALLEL_BATCH_SIZE, topics.length);
    let batchTopics = topics.slice(batchStart, batchEnd);
    
    console.log(`\n=== Processing batch of ${batchTopics.length} topics in parallel (indices ${batchStart + 1}-${batchEnd}/${topics.length}) ===`);
    
    // Check WordPress for existing posts before generating
    if (siteInfo && job.auto_publish) {
      const topicNames = batchTopics.map(t => t.name);
      console.log(`Checking WordPress for existing posts: ${topicNames.join(', ')}`);
      
      try {
        let wpUrl = siteInfo.site_url.trim();
        if (!wpUrl.startsWith('http://') && !wpUrl.startsWith('https://')) {
          wpUrl = 'https://' + wpUrl;
        }
        if (!wpUrl.endsWith('/')) wpUrl += '/';
        
        const credentials = btoa(`${siteInfo.username}:${siteInfo.application_password}`);
        const existingTopics: Set<string> = new Set();
        
        // Helper function to generate expected slug from topic
        const generateSlug = (text: string): string => {
          return text.toLowerCase().trim()
            .replace(/[^a-z0-9\s-]/g, '') // Remove special chars
            .replace(/\s+/g, '-')          // Replace spaces with hyphens
            .replace(/-+/g, '-')           // Remove duplicate hyphens
            .replace(/^-|-$/g, '');        // Remove leading/trailing hyphens
        };
        
        // Check each topic against WordPress using BOTH search and direct slug lookup
        for (const topicName of topicNames) {
          try {
            // Generate expected slugs for this topic
            const topicSlug = generateSlug(topicName);
            const bestTopicSlug = generateSlug(`best ${topicName}`);
            
            let foundMatch = false;
            
            // Method 1: Direct slug lookup (most reliable)
            // Check for exact slug match
            const slugUrl = `${wpUrl}wp-json/wp/v2/posts?slug=${encodeURIComponent(topicSlug)}&status=publish,draft,pending,private,future`;
            const slugResponse = await fetch(slugUrl, {
              headers: { 'Authorization': `Basic ${credentials}` }
            });
            
            if (slugResponse.ok) {
              const slugPosts = await slugResponse.json();
              if (Array.isArray(slugPosts) && slugPosts.length > 0) {
                const post = slugPosts[0];
                existingTopics.add(topicName);
                console.log(`SKIPPING: "${topicName}" - already exists in WordPress (slug: ${topicSlug}, ID: ${post.id}, match: exact slug lookup)`);
                foundMatch = true;
              }
            }
            
            // Check for "best-[topic]" slug match if no exact match found
            if (!foundMatch) {
              const bestSlugUrl = `${wpUrl}wp-json/wp/v2/posts?slug=${encodeURIComponent(bestTopicSlug)}&status=publish,draft,pending,private,future`;
              const bestSlugResponse = await fetch(bestSlugUrl, {
                headers: { 'Authorization': `Basic ${credentials}` }
              });
              
              if (bestSlugResponse.ok) {
                const bestSlugPosts = await bestSlugResponse.json();
                if (Array.isArray(bestSlugPosts) && bestSlugPosts.length > 0) {
                  const post = bestSlugPosts[0];
                  existingTopics.add(topicName);
                  console.log(`SKIPPING: "${topicName}" - already exists in WordPress (slug: ${bestTopicSlug}, ID: ${post.id}, match: best slug lookup)`);
                  foundMatch = true;
                }
              }
            }
            
            // Method 2: Fallback to search (for edge cases with modified slugs)
            if (!foundMatch) {
              const searchUrl = `${wpUrl}wp-json/wp/v2/posts?search=${encodeURIComponent(topicName)}&per_page=100&status=publish,draft,pending,private,future`;
              
              const response = await fetch(searchUrl, {
                headers: { 'Authorization': `Basic ${credentials}` }
              });
              
              if (response.ok) {
                const posts = await response.json();
                
                if (Array.isArray(posts)) {
                  for (const post of posts) {
                    const postTitle = (post.title?.rendered || '').replace(/&#8217;/g, "'").replace(/&#8211;/g, "-").replace(/&amp;/g, "&");
                    const postSlug = (post.slug || '').toLowerCase();
                    const topicLower = topicName.toLowerCase().trim();
                    const titleLower = postTitle.toLowerCase().trim();
                    
                    // STRICT MATCHING - must match one of these:
                    // 1. Exact title match (topic = title)
                    // 2. Title is "Best [topic]" format
                    const isExactTitleMatch = titleLower === topicLower;
                    const isBestTitleMatch = titleLower === `best ${topicLower}`;
                    
                    if (isExactTitleMatch || isBestTitleMatch) {
                      existingTopics.add(topicName);
                      const matchType = isExactTitleMatch ? 'exact title' : 'best title';
                      console.log(`SKIPPING: "${topicName}" - already exists in WordPress as "${postTitle}" (slug: ${postSlug}, ID: ${post.id}, match: ${matchType})`);
                      break;
                    }
                  }
                }
              }
            }
          } catch (error) {
            console.error(`Error checking WordPress for "${topicName}":`, error);
          }
        }
        
        // Filter out topics that already exist in WordPress
        if (existingTopics.size > 0) {
          const originalCount = batchTopics.length;
          batchTopics = batchTopics.filter(t => !existingTopics.has(t.name));
          console.log(`Filtered ${existingTopics.size} existing topics, ${batchTopics.length}/${originalCount} topics remaining in batch`);
          
          // Add skipped topics to completedPosts as already published (only if not already tracked)
          for (const topicName of existingTopics) {
            // Prevent duplicate entries in completedPosts
            const alreadyTracked = completedPosts.some((p: any) => p.topic === topicName);
            if (!alreadyTracked) {
              completedPosts.push({
                topic: topicName,
                skipped: true,
                reason: 'Already exists in WordPress',
              });
            }
          }
        }
      } catch (checkError) {
        console.error('Error checking WordPress for duplicates:', checkError);
        // Continue with generation even if check fails
      }
    }
    
    // Skip if all topics in batch were duplicates
    if (batchTopics.length === 0) {
      console.log('All topics in batch already exist in WordPress, moving to next batch');
      topicsProcessedThisRun += PARALLEL_BATCH_SIZE;
      
      // CRITICAL: Update current_index for skipped batches to prevent reprocessing on self-continue
      const batchEnd = Math.min(batchStart + PARALLEL_BATCH_SIZE, topics.length);
      await supabase
        .from('bulk_generation_jobs')
        .update({
          current_index: batchEnd,
          completed_posts: completedPosts,
          failed_posts: failedPosts,
          updated_at: new Date().toISOString(),
        })
        .eq('id', jobId);
      
      continue;
    }
    
    // Step 1: Generate all posts in parallel
    const generatePromises = batchTopics.map((topic, idx) => {
      // Calculate the correct topic index based on original batch position
      const originalIdx = topics.findIndex(t => t.name === topic.name);
      return processSingleTopic(originalIdx >= 0 ? originalIdx : batchStart + idx, topic);
    });
    
    const generateResults = await Promise.all(generatePromises);
    
    // Step 2: Save and publish successful generations (sequentially for WordPress to avoid race conditions)
    for (let idx = 0; idx < batchTopics.length; idx++) {
      const topic = batchTopics[idx];
      const topicIndex = batchStart + idx;
      const generateResult = generateResults[idx];
      
      if (generateResult.success && generateResult.result) {
        const saveResult = await saveAndPublishPost(topicIndex, topic, generateResult.result);
        
        if (saveResult.completedPost) {
          completedPosts.push(saveResult.completedPost);
        }
        if (saveResult.failedPost) {
          failedPosts.push(saveResult.failedPost);
        }
      } else {
        failedPosts.push({
          topic: topic.name,
          error: generateResult.error || 'Generation failed',
        });
      }
      
      topicsProcessedThisRun++;
    }
    
    // Update job progress after each batch - include updated_at for stuck job detection
    await supabase
      .from('bulk_generation_jobs')
      .update({
        current_index: batchEnd,
        completed_posts: completedPosts,
        failed_posts: failedPosts,
        updated_at: new Date().toISOString(),
      })
      .eq('id', jobId);
    
    console.log(`Batch complete. Processed ${batchEnd}/${topics.length} topics total.`);
  }
  
  // Mark job as completed
  try {
    await supabase
      .from('bulk_generation_jobs')
      .update({
        status: 'completed',
        current_index: topics.length,
        completed_posts: completedPosts,
        failed_posts: failedPosts,
      })
      .eq('id', jobId);
    
    console.log(`Job ${jobId} completed! Generated ${completedPosts.length} posts, ${failedPosts.length} failed`);
  } catch (finalError) {
    console.error('Failed to mark job as completed:', finalError);
  }
}

// Add shutdown handler to log when function is shutting down
addEventListener('beforeunload', (ev: any) => {
  console.log('Function shutdown triggered:', ev.detail?.reason || 'unknown reason');
});

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { jobId }: BulkGenerateRequest = await req.json();
    
    if (!jobId) {
      return new Response(
        JSON.stringify({ success: false, error: 'Missing jobId' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }
    
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
    
    if (!supabaseUrl || !serviceRoleKey || !anonKey) {
      throw new Error('Missing Supabase configuration');
    }
    
    console.log(`Received bulk generation request for job: ${jobId}`);
    
    // Create a service client to check for stuck jobs
    const supabase = createClient(supabaseUrl, serviceRoleKey);
    
    // Check for and recover any stuck jobs (runs in background, non-blocking)
    EdgeRuntime.waitUntil(recoverStuckJobs(supabase, supabaseUrl, anonKey));
    
    // Start background processing for the requested job
    EdgeRuntime.waitUntil(processJob(jobId, supabaseUrl, serviceRoleKey, anonKey));
    
    return new Response(
      JSON.stringify({ success: true, message: 'Bulk generation started in background' }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    console.error('Error starting bulk generation:', error);
    return new Response(
      JSON.stringify({ success: false, error: error instanceof Error ? error.message : 'Unknown error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
