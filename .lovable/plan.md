

## Plan: Use Static Template Image with AI Text Overlay for Featured Images

### Approach

Upload the provided banner image to Supabase Storage, then use Lovable AI image editing (`google/gemini-3.1-flash-image-preview`) to overlay the post title onto the template image for each post. The site name "ManceWP.com" is already baked into the template.

### Steps

**1. Create a Supabase Storage bucket** for the template image (`featured-templates` bucket, public).

**2. Copy the uploaded image** into the project and upload it to the storage bucket so it's accessible via a public URL from the edge function.

**3. Replace `generateMistralFeaturedImage`** in `generate-post/index.ts` with a new `generateFeaturedImage` function that:
   - Fetches the static template image from Supabase Storage
   - Sends it to `google/gemini-3.1-flash-image-preview` via the Lovable AI gateway with an edit instruction: *"Replace the text 'Best SEO Plugin For Wordpress' with '{Title Cased Post Title}'. Keep everything else exactly the same — same background, same 'ManceWP.com' text, same style and font."*
   - Returns the base64 image data URL from the response

**4. Update all 4 call sites** in `generate-post/index.ts` where featured images are obtained:
   - Line 849: recipe posts — replace `searchFeaturedImage(topic)` with `generateFeaturedImage(topic)`
   - Line 1136: info list posts — replace `generateMistralFeaturedImage(...)` with `generateFeaturedImage(topic)`
   - Line 1396: general posts — replace `googleImagePromise` with `generateFeaturedImage(topic)`
   - Line 1567: product posts — replace `searchGoogleImage(topic)` with `generateFeaturedImage(topic)`

**5. Update publish functions** (`publish-post`, `bulk-generate`, `republish-posts`): The WordPress media upload code already handles fetching from URLs. For base64 data URLs, we need a small tweak — instead of `fetch(imageUrl)`, detect data URLs and decode the base64 directly to a `Blob`.

**6. Deploy** the `generate-post` function.

### The new `generateFeaturedImage` function

```typescript
async function generateFeaturedImage(topic: string): Promise<string> {
  const LOVABLE_API_KEY = Deno.env.get('LOVABLE_API_KEY');
  if (!LOVABLE_API_KEY) return '';

  const titleCased = topic.split(' ').map(w => 
    w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()
  ).join(' ');

  const templateUrl = `${Deno.env.get('SUPABASE_URL')}/storage/v1/object/public/featured-templates/banner-template.png`;

  const response = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${LOVABLE_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "google/gemini-3.1-flash-image-preview",
      messages: [{
        role: "user",
        content: [
          { type: "text", text: `Replace the subtitle text with "${titleCased}". Keep everything else identical.` },
          { type: "image_url", image_url: { url: templateUrl } }
        ]
      }],
      modalities: ["image", "text"]
    })
  });

  const data = await response.json();
  return data.choices?.[0]?.message?.images?.[0]?.image_url?.url || '';
}
```

### Files Modified

| File | Change |
|------|--------|
| `supabase/functions/generate-post/index.ts` | Replace Mistral function with Lovable AI edit function; update all 4 call sites |
| `supabase/functions/publish-post/index.ts` | Handle base64 data URL in image upload |
| `supabase/functions/bulk-generate/index.ts` | Handle base64 data URL in image upload |
| `supabase/functions/republish-posts/index.ts` | Handle base64 data URL in image upload |

