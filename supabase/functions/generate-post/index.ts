import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

interface AmazonProduct {
  asin: string;
  title: string;
  imageUrl: string;
  detailPageUrl: string;
  price: string;
  features: string[];
  isPrime: boolean;
}

interface GenerateRequest {
  topic: string;
  keywords: string[];
  itemCount: number;
  introPrompt: string;
  productPrompt: string;
  contentPrompt?: string; // For article type templates
  templateType?: string; // 'listicle' | 'howto' | 'review' | 'comparison' | 'article'
  tone: string;
  includeImages: boolean;
  includeAffiliateLinks: boolean;
  amazonAffiliateTag?: string; // Site-specific Amazon affiliate tag
}

async function searchAmazon(query: string, itemCount: number, customTag?: string): Promise<AmazonProduct[]> {
  const accessKey = Deno.env.get('AMAZON_ACCESS_KEY');
  const secretKey = Deno.env.get('AMAZON_SECRET_KEY');
  const defaultTag = Deno.env.get('AMAZON_PARTNER_TAG');
  
  // Use custom tag if provided, otherwise fall back to default
  const partnerTag = customTag || defaultTag;

  if (!accessKey || !secretKey || !partnerTag) {
    console.log('Amazon API credentials not configured, using placeholders');
    return [];
  }
  
  console.log('Using Amazon affiliate tag:', partnerTag);

  try {
    // Helper functions for AWS signature
    async function hmacSha256(key: ArrayBuffer, data: string): Promise<ArrayBuffer> {
      const cryptoKey = await crypto.subtle.importKey(
        "raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
      );
      return await crypto.subtle.sign("HMAC", cryptoKey, new TextEncoder().encode(data));
    }

    async function getSignatureKey(key: string, dateStamp: string, regionName: string, serviceName: string): Promise<ArrayBuffer> {
      const kDate = await hmacSha256(new TextEncoder().encode("AWS4" + key).buffer as ArrayBuffer, dateStamp);
      const kRegion = await hmacSha256(kDate, regionName);
      const kService = await hmacSha256(kRegion, serviceName);
      return await hmacSha256(kService, "aws4_request");
    }

    function toHex(buffer: ArrayBuffer): string {
      return Array.from(new Uint8Array(buffer)).map(b => b.toString(16).padStart(2, '0')).join('');
    }

    async function sha256(message: string): Promise<string> {
      const msgBuffer = new TextEncoder().encode(message);
      const hashBuffer = await crypto.subtle.digest('SHA-256', msgBuffer);
      return toHex(hashBuffer);
    }

    const host = 'webservices.amazon.com';
    const region = 'us-east-1';
    const service = 'ProductAdvertisingAPI';
    const endpoint = `https://${host}/paapi5/searchitems`;

    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.substring(0, 8);

    const payload = JSON.stringify({
      Keywords: query,
      PartnerTag: partnerTag,
      PartnerType: 'Associates',
      Marketplace: 'www.amazon.com',
      Resources: [
        'Images.Primary.Large',
        'ItemInfo.Title',
        'ItemInfo.Features',
        'ItemInfo.ProductInfo',
        'Offers.Listings.Price',
        'Offers.Listings.DeliveryInfo.IsPrimeEligible'
      ],
      SearchIndex: 'All',
      ItemCount: Math.min(itemCount, 10)
    });

    const payloadHash = await sha256(payload);

    const canonicalHeaders = 
      `content-encoding:amz-1.0\n` +
      `content-type:application/json; charset=utf-8\n` +
      `host:${host}\n` +
      `x-amz-date:${amzDate}\n` +
      `x-amz-target:com.amazon.paapi5.v1.ProductAdvertisingAPIv1.SearchItems\n`;

    const signedHeaders = 'content-encoding;content-type;host;x-amz-date;x-amz-target';
    const canonicalRequest = `POST\n/paapi5/searchitems\n\n${canonicalHeaders}\n${signedHeaders}\n${payloadHash}`;

    const algorithm = 'AWS4-HMAC-SHA256';
    const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
    const canonicalRequestHash = await sha256(canonicalRequest);
    const stringToSign = `${algorithm}\n${amzDate}\n${credentialScope}\n${canonicalRequestHash}`;

    const signingKey = await getSignatureKey(secretKey, dateStamp, region, service);
    const signatureBuffer = await hmacSha256(signingKey, stringToSign);
    const signature = toHex(signatureBuffer);

    const authorizationHeader = 
      `${algorithm} Credential=${accessKey}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

    console.log('Searching Amazon for:', query);

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Encoding': 'amz-1.0',
        'Host': host,
        'X-Amz-Date': amzDate,
        'X-Amz-Target': 'com.amazon.paapi5.v1.ProductAdvertisingAPIv1.SearchItems',
        'Authorization': authorizationHeader,
      },
      body: payload,
    });

    const data = await response.json();

    if (!response.ok) {
      console.error('Amazon API error:', data);
      return [];
    }

    return (data.SearchResult?.Items || []).map((item: any) => ({
      asin: item.ASIN,
      title: item.ItemInfo?.Title?.DisplayValue || 'Unknown Product',
      imageUrl: item.Images?.Primary?.Large?.URL || '',
      detailPageUrl: item.DetailPageURL || '',
      price: item.Offers?.Listings?.[0]?.Price?.DisplayAmount || 'Price not available',
      features: item.ItemInfo?.Features?.DisplayValues || [],
      isPrime: item.Offers?.Listings?.[0]?.DeliveryInfo?.IsPrimeEligible || false,
    }));
  } catch (error) {
    console.error('Error searching Amazon:', error);
    return [];
  }
}

// Extract a clean, generic product title from a verbose Amazon title
function extractSmartTitle(amazonTitle: string): string {
  const normalized = amazonTitle
    .toLowerCase()
    .replace(/[\-–—,]/g, ' ')
    .replace(/\d+/g, ' ')
    .replace(/[^a-z'\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const padded = ` ${normalized} `;
  const containsKeyword = (keyword: string) => padded.includes(` ${keyword.trim()} `);
  const hasAny = (keywords: string[]) => keywords.some((kw) => containsKeyword(kw));

  const womenKeywords = ["women", "women's", 'woman', 'female', 'lady', 'her', 'girl', 'girls'];
  const menKeywords = ["men", "men's", 'man', 'male', 'him', 'boy', 'boys', 'guy', 'guys'];

  const isWomen = womenKeywords.some((kw) => containsKeyword(kw));
  const isMen = menKeywords.some((kw) => containsKeyword(kw));

  const hasFunny = hasAny(['funny', 'humor', 'humorous', 'joke', 'sarcastic']);
  const hasCozy = hasAny(['cozy', 'fuzzy', 'soft', 'warm', 'plush', 'fluffy', 'comfy']);
  const hasVintage = hasAny(['vintage', 'retro', 'classic']);
  const hasUnique = hasAny(['unique', 'personalized', 'custom', 'handmade', 'special']);
  const hasFancy = hasAny(['fancy', 'luxury', 'premium', 'silk', 'lace', 'elegant', 'designer']);

  const bagLike = hasAny(['tote bag', 'canvas tote', 'handbag', 'shoulder bag', 'makeup bag', 'travel bag', 'bag', 'purse']);

  type CategoryConfig = { baseTitle: string; useGender: boolean };
  let category: CategoryConfig = { baseTitle: 'Gift Item', useGender: false };

  // Priority category mapping (strictly generic titles)
  if (hasAny(['underwear', 'boxer', 'brief', 'briefs', 'panty', 'panties', 'lingerie', 'bra', 'thong'])) {
    category = { baseTitle: 'Underwear', useGender: true };
  } else if (hasAny(['novel', 'fiction', 'story book', 'book'])) {
    category = { baseTitle: 'Fiction Story Book', useGender: false };
  } else if (hasAny(['sock', 'socks'])) {
    category = { baseTitle: 'Socks', useGender: true };
  } else if (bagLike) {
    category = { baseTitle: 'Tote Bag', useGender: false };
  } else if (hasAny(['mug', 'cup'])) {
    category = { baseTitle: 'Gift Mug', useGender: false };
  } else if (!bagLike && hasAny(['greeting card', 'gift card', 'card'])) {
    category = { baseTitle: 'Gift Card', useGender: false };
  } else if (hasAny(['t shirt', 'tee', 'hoodie', 'sweatshirt'])) {
    category = { baseTitle: 'Graphic Shirt', useGender: true };
  } else if (hasAny(['watch'])) {
    category = { baseTitle: 'Watch', useGender: true };
  } else if (hasAny(['blanket', 'throw'])) {
    category = { baseTitle: 'Soft Blanket', useGender: false };
  } else if (hasAny(['pillow', 'cushion'])) {
    category = { baseTitle: 'Decorative Pillow', useGender: false };
  } else if (hasAny(['bracelet', 'necklace', 'ring', 'earring', 'jewelry', 'jewellery'])) {
    category = { baseTitle: 'Jewelry Gift', useGender: false };
  } else if (hasAny(['wallet'])) {
    category = { baseTitle: 'Wallet', useGender: true };
  } else if (hasAny(['keychain', 'key chain'])) {
    category = { baseTitle: 'Gift Keychain', useGender: false };
  } else if (hasAny(['toy', 'game', 'puzzle', 'lego', 'stem'])) {
    category = { baseTitle: 'Kids Toy Gift', useGender: false };
  } else if (hasAny(['journal', 'notebook', 'planner'])) {
    category = { baseTitle: 'Gift Journal', useGender: false };
  } else if (hasAny(['candle'])) {
    category = { baseTitle: 'Scented Candle', useGender: false };
  } else if (hasAny(['ornament', 'decoration', 'decor'])) {
    category = { baseTitle: 'Home Decor Gift', useGender: false };
  }

  const styleWords: string[] = [];
  if (hasVintage) styleWords.push('Vintage');
  if (hasUnique) styleWords.push('Unique');

  if (styleWords.length === 0) {
    if (hasFunny) styleWords.push('Funny');
    else if (hasCozy) styleWords.push('Cozy');
    else if (hasFancy) styleWords.push('Fancy');
  }

  const genderPrefix = category.useGender
    ? isWomen && !isMen
      ? "Women's"
      : isMen && !isWomen
        ? "Men's"
        : ''
    : '';

  const titleParts = [...styleWords.slice(0, 2), ...(genderPrefix ? [genderPrefix] : []), category.baseTitle];
  const genericTitle = titleParts.join(' ').trim();

  const cleaned = genericTitle
    .replace(/[\-–—,]/g, ' ')
    .replace(/\d+/g, ' ')
    .replace(/[^A-Za-z'\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return cleaned || 'Gift Item';
}

async function generateWithAI(prompt: string, strictUserPrompt: boolean = false): Promise<string> {
  const model = "ministral-3b-2512";
  
  const MISTRAL_API_KEY = Deno.env.get("MISTRAL_API_KEY");
  if (!MISTRAL_API_KEY) {
    throw new Error("MISTRAL_API_KEY is not configured");
  }

  // OPTIMIZED: Minimal system prompts to reduce input tokens (~65 tokens saved per call)
  const systemContent = strictUserPrompt 
    ? "Plain text only. No markdown/asterisks. 2 paragraphs, max 75 words. Be concise."
    : "Plain text only. No markdown. No commentary.";

  const response = await fetch("https://api.mistral.ai/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${MISTRAL_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: model,
      messages: [
        { role: "system", content: systemContent },
        { role: "user", content: prompt }
      ],
      temperature: strictUserPrompt ? 0.3 : 0.7, // Lower temperature for strict prompts to follow instructions better
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error("Mistral AI error:", response.status, errorText);
    if (response.status === 429) throw new Error("Rate limits exceeded, please try again later.");
    if (response.status === 401) throw new Error("Invalid Mistral API key.");
    throw new Error(`Mistral AI generation failed: ${errorText}`);
  }

  const data = await response.json();
  return data.choices?.[0]?.message?.content || "";
}

async function generateFeatureImage(topic: string): Promise<string | null> {
  const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
  if (!LOVABLE_API_KEY) {
    console.log('LOVABLE_API_KEY not configured, skipping feature image generation');
    return null;
  }

  try {
    console.log('Generating feature image for topic:', topic);
    
    const imagePrompt = `Create a professional, high-quality blog header image for an article about "${topic}". The image should be visually appealing, relevant to the topic, and suitable as a featured image for a product review blog post. Use warm, inviting colors and a clean, modern aesthetic. Photorealistic style. No text in the image.`;
    
    const response = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${LOVABLE_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "google/gemini-2.5-flash-image-preview",
        messages: [
          { role: "user", content: imagePrompt }
        ],
        modalities: ["image", "text"]
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error("Feature image generation error:", response.status, errorText);
      if (response.status === 429) {
        console.log('Rate limited on image generation, skipping feature image');
        return null;
      }
      return null;
    }

    const data = await response.json();
    const imageUrl = data.choices?.[0]?.message?.images?.[0]?.image_url?.url;
    
    if (imageUrl) {
      console.log('Feature image generated successfully');
      return imageUrl;
    }
    
    console.log('No image URL in response');
    return null;
  } catch (error) {
    console.error('Error generating feature image:', error);
    return null;
  }
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const request: GenerateRequest = await req.json();
    const { topic, keywords, itemCount, tone, includeImages, includeAffiliateLinks, templateType, contentPrompt, amazonAffiliateTag } = request;
    
    // Use provided prompts or fall back to sensible defaults
    const introPrompt = request.introPrompt?.trim() || 
      `Write an engaging 2-paragraph introduction for a blog post about {{TOPIC}}. The first paragraph should hook the reader by addressing their pain points or desires. The second paragraph should preview what they will discover in the article. Keep it conversational and use a ${tone} tone.`;
    
    const productPrompt = request.productPrompt?.trim() || 
      `Write a compelling 2-3 sentence product description for {{PRODUCT_TITLE}} in the context of {{TOPIC}}. Highlight the key benefits and why someone looking for {{TOPIC}} would love this product. Be specific and persuasive without being salesy. Use a ${tone} tone.`;

    console.log('Generating post for topic:', topic);
    console.log('Template type:', templateType || 'listicle (default)');

    // Use topic directly as the title (no AI generation needed)
    const title = topic;
    console.log('Using topic as title:', title);

    // Check if this is an article template (no products, just content)
    if (templateType === 'article') {
      console.log('Generating simple article content...');
      
      const articlePrompt = contentPrompt?.trim() || 
        `Write a comprehensive, informative blog article about {{TOPIC}}. Include an engaging introduction, well-organized body paragraphs with helpful information, and a thoughtful conclusion. Use clear headings to structure the content. Write in a ${tone} tone. Aim for 800-1200 words.`;
      
      const filledArticlePrompt = articlePrompt
        .replace(/\{\{TOPIC\}\}/g, topic)
        .replace(/\{topic\}/g, topic);
      
      console.log('Article prompt:', filledArticlePrompt.substring(0, 100) + '...');
      
      // Generate article content only (no tags/keywords generation to save API credits)
      const articleContent = await generateWithAI(filledArticlePrompt);
      
      // Wrap content in styled div
      const content = `
<div style="font-size: 1.05rem; line-height: 1.8; color: #2d3748;">
${articleContent}
</div>`;

      const excerpt = articleContent.substring(0, 160).replace(/\n/g, ' ').replace(/<[^>]*>/g, '').trim() + '...';

      console.log('Article generation complete!');

      return new Response(
        JSON.stringify({
          success: true,
          title,
          content,
          excerpt,
          products: [],
          tags: [],
          keywords: keywords || [],
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Original listicle/product-based generation flow
    console.log('Using intro prompt:', introPrompt.length > 0 ? introPrompt.substring(0, 100) + '...' : 'EMPTY - using default');
    console.log('Using product prompt:', productPrompt.length > 0 ? productPrompt.substring(0, 100) + '...' : 'EMPTY - using default');

    // Step 1: Search Amazon for products
    console.log('Step 1: Searching Amazon for products...');
    
    const products = await searchAmazon(topic, itemCount, amazonAffiliateTag);
    
    // If no products found, create placeholder products
    let finalProducts = products;
    if (products.length === 0) {
      console.log('No Amazon products found, using placeholders');
      finalProducts = Array.from({ length: itemCount }, (_, i) => ({
        asin: `placeholder-${i + 1}`,
        title: `Product ${i + 1} for ${topic}`,
        imageUrl: 'https://via.placeholder.com/300x300?text=Product+Image',
        detailPageUrl: '#',
        price: 'Check Amazon for price',
        features: ['Quality product', 'Great reviews'],
        isPrime: false,
      }));
    }

    console.log(`Found ${finalProducts.length} products`);

    // Step 2: Generate intro paragraphs only (no tags/keywords to save API credits)
    console.log('Step 2: Generating intro paragraphs...');
    
    // Support both {topic} and {{TOPIC}} placeholders for flexibility
    const filledIntroPrompt = introPrompt
      .replace(/\{\{TOPIC\}\}/g, topic)
      .replace(/\{topic\}/g, topic);
    console.log('Filled intro prompt:', filledIntroPrompt);
    
    const introContent = await generateWithAI(filledIntroPrompt);

    // Step 3: Generate product descriptions + clean titles in SINGLE CALL per product (TOKEN OPTIMIZED)
    // This saves ~200 tokens per product by combining 2 calls into 1
    console.log('Step 3: Generating product descriptions + titles (combined calls)...');
    
    const productPromises = finalProducts.map(async (product, i) => {
      // Use user's product prompt with placeholders replaced
      const filledProductPrompt = productPrompt
        .replace(/\{\{PRODUCT_TITLE\}\}/g, product.title)
        .replace(/\{\{TOPIC\}\}/g, topic)
        .replace(/\{product_title\}/g, product.title)
        .replace(/\{topic\}/g, topic);
      
      // OPTIMIZED: Only ask AI for product description (no title - use deterministic extraction)
      const combinedPrompt = filledProductPrompt;
      
      if (i === 0) {
        console.log('Product prompt (sample):', combinedPrompt.substring(0, 200) + '...');
      }
      
      const productDescription_raw = await generateWithAI(combinedPrompt, true);
      
      // Clean up description
      let productDescription = productDescription_raw
        .replace(/\|{2,}TITLE\|{2,}/gi, '')
        .replace(/\|{3}[^|]+\|{3}/g, '')
        .replace(/^DESCRIPTION:\s*/i, '')
        .replace(/TITLE:\s*.+$/im, '')
        .replace(/\*/g, '')
        .replace(/\r\n/g, '\n')
        .replace(/\n\s*\n/g, '\n\n')
        .replace(/\n{3,}/g, '\n\n')
        .replace(/[ \t]+/g, ' ')
        .trim();
      
      const paragraphCount = productDescription.split('\n\n').filter(p => p.trim()).length;
      console.log(`Product ${i + 1} paragraph count: ${paragraphCount}`);
      
      // Always use deterministic title extraction from Amazon product name
      const displayTitle = extractSmartTitle(product.title);
      
      console.log(`Product ${i + 1} - Amazon: "${product.title.substring(0, 60)}..." → Clean: "${displayTitle}"`);
      
      // Build the simplified product block HTML
      const productBlock = `
<div style="background: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; padding: 25px 40px 25px 25px; margin: 30px 0;">
  <h3 class="amztitle" style="font-size: 1.3rem; font-weight: 700; color: #1a202c; margin: 0 0 20px 0;"><a href="${product.detailPageUrl}" target="_blank" rel="noopener noreferrer nofollow" style="color: #1a202c; text-decoration: none;" onmouseover="this.style.color='#FA5FAA'" onmouseout="this.style.color='#1a202c'">${i + 1}. ${displayTitle}</a></h3>
  <div style="display: flex; gap: 25px; align-items: flex-start;">
    <div style="flex: 0 0 33%; text-align: center;">${product.imageUrl ? `<a href="${product.detailPageUrl}" target="_blank" rel="noopener noreferrer nofollow"><img src="${product.imageUrl}" alt="${displayTitle}" style="max-width: 100%; height: auto; border-radius: 6px; box-shadow: none !important; transition: transform 0.3s ease;" onmouseover="this.style.transform='scale(1.05)'" onmouseout="this.style.transform='scale(1)'" /></a>` : ''}</div>
    <div style="flex: 0 0 67%;">
      <div style="color: #4a5568; line-height: 1.8; font-size: 1rem; margin-bottom: 20px;">${productDescription.split('\n\n').filter(p => p.trim()).map(p => `<p style="margin: 0 0 15px 0;">${p.trim()}</p>`).join('')}</div>
      <a href="${product.detailPageUrl}" target="_blank" rel="noopener noreferrer nofollow" class="amzbutton">Buy on Amazon</a>
    </div>
  </div>
</div>
`;
      
      return { index: i, block: productBlock, title: displayTitle };
    });

    const productResults = await Promise.all(productPromises);
    // Sort by index to maintain order
    const sortedResults = productResults.sort((a, b) => a.index - b.index);
    const productBlocks = sortedResults.map(r => r.block);

    console.log('Step 5: Assembling final content...');

    // Assemble final content - simple intro + h2 heading + product blocks only
    const content = `
<div style="font-size: 1.05rem; line-height: 1.8; color: #2d3748; margin-bottom: 30px;">
${introContent}
</div>

<h2 style="font-size: 1.75rem; font-weight: 700; color: #1a202c; margin: 40px 0 30px 0; text-align: center;">${topic} in 2026</h2>

${productBlocks.join('\n')}`;

    const excerpt = introContent.substring(0, 160).replace(/\n/g, ' ').trim() + '...';

    console.log('Post generation complete!');

    return new Response(
      JSON.stringify({
        success: true,
        title,
        content,
        excerpt,
        products: finalProducts.map(p => ({ title: p.title, asin: p.asin })),
        tags: [],
        keywords: keywords || [],
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    console.error('Error generating post:', error);
    return new Response(
      JSON.stringify({ 
        success: false, 
        error: error instanceof Error ? error.message : 'Failed to generate post' 
      }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
