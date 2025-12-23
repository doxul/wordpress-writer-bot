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
  tone: string;
  includeImages: boolean;
  includeAffiliateLinks: boolean;
}

async function searchAmazon(query: string, itemCount: number): Promise<AmazonProduct[]> {
  const accessKey = Deno.env.get('AMAZON_ACCESS_KEY');
  const secretKey = Deno.env.get('AMAZON_SECRET_KEY');
  const partnerTag = Deno.env.get('AMAZON_PARTNER_TAG');

  if (!accessKey || !secretKey || !partnerTag) {
    console.log('Amazon API credentials not configured, using placeholders');
    return [];
  }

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

async function generateWithAI(prompt: string, model: string = "mistral-large-latest"): Promise<string> {
  const MISTRAL_API_KEY = Deno.env.get("MISTRAL_API_KEY");
  if (!MISTRAL_API_KEY) {
    throw new Error("MISTRAL_API_KEY is not configured");
  }

  console.log(`Calling Mistral AI with model: ${model}`);

  const response = await fetch("https://api.mistral.ai/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${MISTRAL_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: model,
      messages: [
        { role: "system", content: "You are a professional content writer. Write engaging, SEO-friendly content. Return only the requested content without any meta commentary or markdown code blocks." },
        { role: "user", content: prompt }
      ],
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error("Mistral AI error:", response.status, errorText);
    if (response.status === 429) {
      throw new Error("Rate limits exceeded, please try again later.");
    }
    if (response.status === 401) {
      throw new Error("Invalid Mistral API key.");
    }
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
    const { topic, keywords, itemCount, tone, includeImages, includeAffiliateLinks } = request;
    
    // Use provided prompts or fall back to sensible defaults
    const introPrompt = request.introPrompt?.trim() || 
      `Write an engaging 2-paragraph introduction for a blog post about {{TOPIC}}. The first paragraph should hook the reader by addressing their pain points or desires. The second paragraph should preview what they will discover in the article. Keep it conversational and use a ${tone} tone.`;
    
    const productPrompt = request.productPrompt?.trim() || 
      `Write a compelling 2-3 sentence product description for {{PRODUCT_TITLE}} in the context of {{TOPIC}}. Highlight the key benefits and why someone looking for {{TOPIC}} would love this product. Be specific and persuasive without being salesy. Use a ${tone} tone.`;

    console.log('Generating post for topic:', topic);
    console.log('Using intro prompt:', introPrompt.length > 0 ? introPrompt.substring(0, 100) + '...' : 'EMPTY - using default');
    console.log('Using product prompt:', productPrompt.length > 0 ? productPrompt.substring(0, 100) + '...' : 'EMPTY - using default');

    // Use topic directly as the title (no AI generation needed)
    const title = topic;
    console.log('Using topic as title:', title);

    // Step 1: Start multiple operations in parallel
    console.log('Step 1: Starting parallel operations (Amazon search + Feature image)...');
    
    const [products, featureImageUrl] = await Promise.all([
      searchAmazon(topic, itemCount),
      generateFeatureImage(topic)
    ]);
    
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
    console.log(`Feature image: ${featureImageUrl ? 'Generated' : 'Not available'}`);

    // Step 2: Generate intro using the template prompt
    console.log('Step 2: Generating intro paragraphs...');
    // Support both {topic} and {{TOPIC}} placeholders for flexibility
    const filledIntroPrompt = introPrompt
      .replace(/\{\{TOPIC\}\}/g, topic)
      .replace(/\{topic\}/g, topic);
    console.log('Filled intro prompt:', filledIntroPrompt);
    const introContent = await generateWithAI(filledIntroPrompt);

    // Step 3: Generate product descriptions IN PARALLEL for speed
    console.log('Step 3: Generating product descriptions in parallel...');
    
    const productPromises = finalProducts.map(async (product, i) => {
      console.log(`Generating description for product ${i + 1}: ${product.title}`);
      
      // Support multiple placeholder formats for flexibility
      const filledProductPrompt = productPrompt
        .replace(/\{\{TOPIC\}\}/gi, topic)
        .replace(/\{topic\}/gi, topic)
        .replace(/\{\{PRODUCT_TITLE\}\}/gi, product.title)
        .replace(/\{\{PRODUCT_NAME\}\}/gi, product.title)
        .replace(/\{product\}/gi, product.title)
        .replace(/\{product_name\}/gi, product.title)
        .replace(/\{product_title\}/gi, product.title);
      
      // Log the filled prompt for the first product to verify it's working
      if (i === 0) {
        console.log('Filled product prompt (sample):', filledProductPrompt);
      }
      
      const productDescription = await generateWithAI(filledProductPrompt);
      
      // Build the product block HTML with IMAGE LEFT, TEXT RIGHT layout
      let productBlock = `
<div class="product-block" style="background: #ffffff; border: 1px solid #e5e7eb; border-radius: 12px; padding: 24px; margin: 24px 0; box-shadow: 0 2px 8px rgba(0,0,0,0.06);">
  <h3 style="font-size: 1.25rem; font-weight: 600; color: #1f2937; margin: 0 0 20px 0;">${i + 1}. ${product.title}</h3>
  
  <div style="display: flex; flex-wrap: wrap; gap: 24px; align-items: flex-start;">
`;
      
      // Left side: Product image
      if (includeImages && product.imageUrl) {
        productBlock += `
    <div style="flex: 0 0 auto; width: 200px;">
      <a href="${product.detailPageUrl}" target="_blank" rel="noopener noreferrer nofollow">
        <img src="${product.imageUrl}" alt="${product.title}" style="width: 100%; height: auto; border-radius: 8px; transition: transform 0.2s;" onmouseover="this.style.transform='scale(1.02)'" onmouseout="this.style.transform='scale(1)'" />
      </a>
    </div>
`;
      }
      
      // Right side: Product description
      productBlock += `
    <div style="flex: 1; min-width: 280px;">
      <div style="color: #374151; line-height: 1.7; margin-bottom: 16px;">
        ${productDescription}
      </div>
      
      <div style="display: flex; align-items: center; gap: 12px; flex-wrap: wrap;">
        <span style="font-size: 1.125rem; font-weight: 700; color: #059669;">${product.price}</span>
        ${product.isPrime ? '<span style="background: #0066c0; color: white; padding: 2px 8px; border-radius: 4px; font-size: 0.75rem; font-weight: 600;">✓ Prime</span>' : ''}
`;

      if (includeAffiliateLinks) {
        productBlock += `
        <a href="${product.detailPageUrl}" target="_blank" rel="noopener noreferrer nofollow" style="display: inline-flex; align-items: center; gap: 8px; background: linear-gradient(to bottom, #f7dfa5, #f0c14b); border: 1px solid #a88734; border-radius: 6px; padding: 10px 20px; color: #111; font-weight: 600; text-decoration: none; cursor: pointer; transition: all 0.2s; margin-left: auto;" onmouseover="this.style.background='linear-gradient(to bottom, #f5d78e, #eeb933)'" onmouseout="this.style.background='linear-gradient(to bottom, #f7dfa5, #f0c14b)'">
          <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/></svg>
          Buy on Amazon
        </a>
`;
      }

      productBlock += `
      </div>
    </div>
  </div>
</div>
`;
      
      return { index: i, block: productBlock };
    });

    const productResults = await Promise.all(productPromises);
    // Sort by index to maintain order
    const productBlocks = productResults
      .sort((a, b) => a.index - b.index)
      .map(r => r.block);

    // Step 4: Generate conclusion
    console.log('Step 4: Generating conclusion...');
    const conclusionPrompt = `Write a brief conclusion (2-3 sentences) for a listicle article about "${topic}". Summarize the value of the products mentioned and encourage the reader to make a choice. Tone: ${tone}.`;
    const conclusion = await generateWithAI(conclusionPrompt);

    // Build feature image HTML if available
    const featureImageHtml = featureImageUrl ? `
<div style="margin: 0 0 32px 0; text-align: center;">
  <img src="${featureImageUrl}" alt="${topic}" style="max-width: 100%; height: auto; border-radius: 12px; box-shadow: 0 4px 12px rgba(0,0,0,0.1);" />
</div>
` : '';

    // Assemble final content with feature image at top
    const amazonDisclosure = `
<div style="background: #D4E1EE; border: 1px solid #284D8E; border-radius: 8px; padding: 16px; margin: 24px 0; text-align: center;">
  <p style="margin: 0; color: #1e3a5f; font-size: 0.875rem;">
    <strong>Disclosure:</strong> As an Amazon Associate, we earn from qualifying purchases. This means we may receive a small commission at no extra cost to you when you buy through our links.
  </p>
</div>
`;

    const content = `${featureImageHtml}

${introContent}

${amazonDisclosure}

<h2 style="font-size: 1.75rem; font-weight: 700; color: #1f2937; margin: 32px 0 24px 0;">Top ${finalProducts.length} ${topic}</h2>

${productBlocks.join('\n')}

<h2 style="font-size: 1.5rem; font-weight: 700; color: #1f2937; margin: 32px 0 16px 0;">Final Thoughts</h2>

<div style="background: #f9fafb; border-radius: 8px; padding: 20px; line-height: 1.7;">
${conclusion}
</div>`;

    const excerpt = introContent.substring(0, 160).replace(/\n/g, ' ').trim() + '...';

    console.log('Post generation complete!');

    return new Response(
      JSON.stringify({
        success: true,
        title,
        content,
        excerpt,
        products: finalProducts.map(p => ({ title: p.title, asin: p.asin })),
        featureImage: featureImageUrl,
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
