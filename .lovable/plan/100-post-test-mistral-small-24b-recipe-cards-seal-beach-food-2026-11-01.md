# 100-post test: Mistral Small 24B recipe cards (Seal Beach Food Tours, private)

## What you'll get
- 100 new recipe posts on Seal Beach Food Tours, all set to **private** on WordPress, with photos as usual.
- Intro, FAQs and conclusion still written by Llama 3.1 8B (unchanged).
- Recipe card (ingredients, directions, equipment, nutrition, notes) written by **Mistral Small 24B** instead of DeepSeek Flash.
- A report afterwards: exact cost for the 100 posts (Llama part, Mistral part, any repairs), how many came out clean vs needed a repair, and a quality comparison against recent DeepSeek recipe cards (ingredient counts, step counts, nutrition filled in, broken/empty sections).

## Safety
- Only this test run uses Mistral. All running and future runs keep DeepSeek Flash 0731 as the default.
- Uses the next 100 unused Seal Beach topics; duplicate check stays on, so nothing already live is republished.
- If Mistral returns an unusable card, the normal repair step fixes it with DeepSeek on DeepInfra batch (never direct DeepSeek) and it's counted in the report.
- Templates and prompts are not changed.

## Technical details
- `bulk-generate/index.ts`: today the recipe-card batch is hard-coded to `DEEPINFRA_MODEL` (lines ~1990, ~2254). Add an optional per-job recipe-card model override (e.g. job setting `deepinfra_recipe_model`), validated against an allowlist, defaulting to `DEEPINFRA_MODEL`. Repair batches stay on DeepSeek.
- Add pricing for `mistralai/Mistral-Small-24B-Instruct-2501` to the cost tracker so per-post cost is recorded; small unit test for the model-resolution helper (override used only when set, default otherwise).
- Deploy `bulk-generate`, create the private hybrid job for 100 Seal Beach topics with the override, monitor to completion, then compute cost from recorded token usage and pull card stats from the posts.
