## Goal
Add "DeepSeek V4 Flash" (`deepseek-v4-flash`) as a selectable model for the DeepSeek provider in the Bulk Generate tab (and Settings, for consistency).

## Changes

1. **`src/types/index.ts`** — extend `DeepSeekModel`:
   ```ts
   export type DeepSeekModel = 'deepseek-chat' | 'deepseek-reasoner' | 'deepseek-v4-flash';
   ```

2. **`src/components/bulk/BulkGenerator.tsx`** (line 32) — add to `deepseekModels`:
   ```ts
   { value: 'deepseek-v4-flash', label: 'DeepSeek V4 Flash (Fast)' },
   ```

3. **`src/components/settings/AISettings.tsx`** (line 29) — same addition so users can pick it as default.

4. **`src/lib/costEstimator.ts`** — add a price entry for `deepseek-v4-flash` (use same as `deepseek-chat` placeholder until pricing confirmed).

## Not touched
- Edge function (`generate-post`) already routes any DeepSeek model ID directly to `https://api.deepseek.com/v1/chat/completions`, so no backend change is needed.
- `posts.ai_provider` check constraint is on provider (`deepseek`), not model — no DB migration needed.
- Recipe JSON pipeline, prompts, templates: untouched.

## Verification
- Open Bulk Generate → select DeepSeek → confirm "DeepSeek V4 Flash" appears in the model dropdown.
- Run a single bulk generation with it and confirm the post completes (edge logs show `model: deepseek-v4-flash`).
