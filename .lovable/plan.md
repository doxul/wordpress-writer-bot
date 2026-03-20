

## Add Perplexity Sonar as an AI Provider for Content Generation

### Approach
Add Perplexity as a new AI provider option alongside Mistral, Claude, DeepSeek, and Lovable AI. Perplexity Sonar models generate content grounded in real-time web search results, which means your posts will contain more accurate, up-to-date information with citations.

### Perplexity Pricing Context
- **sonar**: ~$5/1000 searches + $1/1M tokens (fast, lightweight)
- **sonar-pro**: ~$5/1000 searches + $3/$15 per 1M tokens (multi-step reasoning, 2× more citations)

### Changes

**1. Connect Perplexity connector**
- Use the Perplexity connector to link your API key — this injects `PERPLEXITY_API_KEY` into edge functions automatically

**2. Database migration**
- Update `posts_ai_provider_check` constraint to include `'perplexity'`

**3. Types — `src/types/index.ts`**
- Add `'perplexity'` to `AIProvider` union
- Add `PerplexityModel` type: `'sonar'`, `'sonar-pro'`

**4. Bulk Generator — `src/components/bulk/BulkGenerator.tsx`**
- Add `perplexityModels` array with Sonar and Sonar Pro
- Add "🔍 Perplexity (Web Search)" as a provider option
- Update model selection logic for the new provider

**5. AI Settings — `src/components/settings/AISettings.tsx`**
- Add Perplexity to the Default Provider dropdown
- Add default model selector for Perplexity

**6. Generate Form — `src/components/generate/GenerateForm.tsx`**
- Update model selection to handle `perplexity` provider

**7. Edge function — `supabase/functions/generate-post/index.ts`**
- Add `perplexity` branch in `generateWithAI()` that calls `https://api.perplexity.ai/chat/completions` with the Sonar model
- Uses the same prompt structure as other providers
- The key difference: Perplexity's responses are grounded in live web search, so content will reference real, current information

**8. Store — `src/stores/appStore.ts`**
- Add default Perplexity model to AI settings defaults

### Files Modified
- 1 database migration (constraint update)
- `src/types/index.ts`
- `src/stores/appStore.ts`
- `src/components/bulk/BulkGenerator.tsx`
- `src/components/settings/AISettings.tsx`
- `src/components/generate/GenerateForm.tsx`
- `supabase/functions/generate-post/index.ts`

