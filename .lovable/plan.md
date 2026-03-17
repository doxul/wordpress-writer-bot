

## Plan: Mistral AI Featured Image Generation for Info List Articles

### What Changes

Replace the Google image search for infolist featured images with Mistral's Beta Conversations API image generation. The generated image will match your sample: purple gradient background, "ManceWP.com" at top, post title in center, relevant WordPress/topic graphics at bottom.

### How It Works (3-step Mistral API flow)

1. **POST `https://api.mistral.ai/v1/conversations`** — Start a conversation with `model: "mistral-medium-latest"`, `tools: [{"type": "image_generation"}]`, and a detailed prompt describing the featured image design
2. **Extract `file_id`** — Parse the response outputs to find the `tool_file` chunk containing the generated image's `file_id`
3. **GET `https://api.mistral.ai/v1/files/{file_id}/url`** — Get a signed URL (valid 24h) for the image, which is used as the `featuredImageUrl`

The signed URL is temporary (24h), but since WordPress downloads and re-hosts media when you set a featured image via the REST API, this is sufficient. The image gets permanently stored on your WordPress site.

### Files Changed

| File | Change |
|------|--------|
| `supabase/functions/generate-post/index.ts` | Add `generateMistralFeaturedImage(topic, siteName)` function. In the infolist branch, replace `searchFeaturedImage(topic)` with this new function. Falls back to `searchFeaturedImage` if Mistral fails. |

### Implementation Details

**New function: `generateMistralFeaturedImage(topic, siteName)`**

```typescript
async function generateMistralFeaturedImage(topic: string, siteName: string): Promise<string> {
  const MISTRAL_API_KEY = Deno.env.get('MISTRAL_API_KEY');
  if (!MISTRAL_API_KEY) return '';

  // Step 1: Create conversation with image_generation tool
  const convResponse = await fetch('https://api.mistral.ai/v1/conversations', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${MISTRAL_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: 'mistral-medium-latest',
      tools: [{ type: 'image_generation' }],
      inputs: `Create a professional blog featured image banner (1200x628px).
        Background: rich purple-to-dark-pink gradient (#57257D to #8B1A6B).
        Top center: "${siteName}" in large bold white text.
        Center: "${topic}" in large bold white text below the site name.
        Bottom: relevant WordPress logo and topic-related icons/graphics.
        Style: clean, modern, professional blog banner.`,
    }),
  });

  // Step 2: Extract file_id from tool_file chunk in outputs
  const convData = await convResponse.json();
  const outputs = convData.outputs || [];
  let fileId = null;
  for (const output of outputs) {
    const content = output.content;
    if (Array.isArray(content)) {
      for (const chunk of content) {
        if (chunk.type === 'tool_file') { fileId = chunk.file_id; break; }
      }
    }
    if (fileId) break;
  }
  if (!fileId) return '';

  // Step 3: Get signed URL
  const urlResponse = await fetch(
    `https://api.mistral.ai/v1/files/${fileId}/url?expiry=24`,
    { headers: { 'Authorization': `Bearer ${MISTRAL_API_KEY}` } }
  );
  const urlData = await urlResponse.json();
  return urlData.url || '';
}
```

**In the infolist branch (line ~1050):** Replace `searchFeaturedImage(topic)` with:
```typescript
generateMistralFeaturedImage(topic, 'ManceWP.com')
  .then(url => url || searchFeaturedImage(topic))
```

This ensures a graceful fallback to the existing Google/Bing image search if Mistral generation fails.

### No Other Changes Needed
- The `MISTRAL_API_KEY` secret is already configured
- The `publish-post` function already handles `featuredImageUrl` and prepends it to content
- The `bulk-generate` function already uses `featuredImageUrl` from `generate-post` responses
- No storage bucket needed since the signed URL is temporary and WordPress re-hosts the image

