# Add OpenAI provider with multiple API keys

Let you store a list of OpenAI API keys in Settings → AI (one per line), pick a default model, and select OpenAI as the provider in Bulk Generate. The edge functions will rotate through your OpenAI keys round-robin per request so multiple keys distribute load and dodge per-key rate limits.

## What you'll see

**Settings → AI Settings**
- New "OpenAI" card alongside Mistral/Claude/DeepSeek/Perplexity
- Textarea to paste API keys, one per line (saved as a list, not a single string)
- Default model dropdown: GPT-5, GPT-5 Mini, GPT-5 Nano, GPT-5.4, GPT-5.4 Mini, GPT-5.5
- "Default AI Provider" dropdown gains "🟢 OpenAI" option

**Bulk Generate**
- Provider dropdown gains "🟢 OpenAI" option
- Model dropdown shows OpenAI models when selected
- Everything else (topics, scheduling, auto-publish) unchanged

**Behavior**
- When OpenAI is selected, the edge function picks the next key from your list per generation call (round-robin, cycles back to start).
- If a key returns 401/429, it's skipped and the next key is tried (within the same call).
- Generated posts are saved with `ai_provider = 'openai'`.

## Out of scope (not changing)

- Locked templates (Listicle, Article, Recipe, Info List, Joke, Fashion News) — prompts and layouts untouched
- Bulk job orchestration (parallelism, delays, retries, recovery)
- Other providers' behavior
- Per-key usage tracking/analytics (just rotation, no dashboards)

## Technical details

**DB migration**
- Add columns to `ai_settings`: `openai_api_keys text[]` (default `'{}'`), `default_openai_model text` (default `'openai/gpt-5-mini'`)
- Update `ai_settings.default_provider` CHECK to allow `'openai'` (currently only `mistral|gemini`)
- Update `posts.ai_provider` CHECK to allow `'openai'`

**Types (`src/types/index.ts`)**
- `AIProvider` += `'openai'`
- New `OpenAIModel` union
- `AISettings` += `openaiApiKeys: string[]`, `defaultOpenAIModel: OpenAIModel`

**Store (`src/stores/appStore.ts`)**
- Default AI settings include empty `openaiApiKeys` array and default model
- `setAISettings` and `setAISettingsFromCloud` persist/read the new columns

**Settings UI (`src/components/settings/AISettings.tsx`)**
- New OpenAI card with `<Textarea>` (one key per line, parsed `split('\n').map(s=>s.trim()).filter(Boolean)` on save)
- Show count of keys configured + masked previews
- Model `<Select>` with OpenAI model list
- Default-provider `<Select>` adds OpenAI option

**Bulk Generate (`src/components/bulk/BulkGenerator.tsx`)**
- Add `openaiModels` list
- Provider `<Select>` adds OpenAI option
- `handleProviderChange` and initial `model` state handle `'openai'`
- `models` ternary chain includes OpenAI

**Edge function (`supabase/functions/generate-post/index.ts`)**
- Add `currentProvider === "openai"` branch in `generateWithAI` and `generateWithAIMulti` (the two call sites at lines ~1393 and ~1574)
- Use OpenAI Chat Completions API: `https://api.openai.com/v1/chat/completions`, strip `openai/` prefix from model id when sending
- Pull `openai_api_keys` array from the user's `ai_settings` row at request start; keep a module-level round-robin index that advances per call; on 401/429, retry with next key (cap retries at `keys.length`)
- Existing prompt logic, output parsing, joke rounds, timeouts — unchanged

**No changes needed in `bulk-generate/index.ts`** — it just passes `ai_provider` / `ai_model` through to `generate-post`.

## Verification

1. Add 2+ OpenAI keys in Settings, pick GPT-5 Mini default → reload, keys persist.
2. Bulk Generate: pick OpenAI + a model, start a 3-topic job on the Article template.
3. Confirm in DB that the 3 posts have `ai_provider='openai'` and content rendered correctly.
4. Check edge function logs show "Using AI provider: openai" and round-robin key index advancing (`key #1`, `key #2`, `key #1`…).
5. Temporarily add one bogus key first in the list → next post should log the 401 skip and succeed on the next key.
