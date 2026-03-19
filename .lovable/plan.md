

## Add Google (Lovable AI) Models to Bulk Generation

### What Changes

**1. Frontend — `src/components/bulk/BulkGenerator.tsx`**
- Add a `googleModels` array with all available Google models:
  - `google/gemini-3.1-pro-preview` — Gemini 3.1 Pro (Latest)
  - `google/gemini-3-flash-preview` — Gemini 3 Flash (Fast)
  - `google/gemini-2.5-pro` — Gemini 2.5 Pro (Most Capable)
  - `google/gemini-2.5-flash` — Gemini 2.5 Flash (Balanced)
  - `google/gemini-2.5-flash-lite` — Gemini 2.5 Flash Lite (Cheapest)
- Add `lovable-ai` as a provider option in the provider `<Select>` (e.g. "🌐 Google Gemini (Lovable AI)")
- Update `handleProviderChange` to default to `google/gemini-3-flash-preview` when `lovable-ai` is selected
- Update the `models` variable to include `googleModels` when provider is `lovable-ai`
- Update initial `model` state to handle the `lovable-ai` provider

**2. Backend — `supabase/functions/generate-post/index.ts`**
- Add a `lovable-ai` branch in `generateWithAI()` that calls `https://ai.gateway.lovable.dev/v1/chat/completions` using the auto-provisioned `LOVABLE_API_KEY`, passing the selected Google model
- Handle 429/402 errors with clear messages

**3. Database constraint**
- The `posts_ai_provider_check` constraint already includes `'lovable-ai'`, so no migration needed.

**4. Types — `src/types/index.ts`**
- Already has `'lovable-ai'` in the `AIProvider` union — no change needed.

### Summary
Three files modified: BulkGenerator (UI), generate-post edge function (backend routing), and redeploy. No database changes required.

