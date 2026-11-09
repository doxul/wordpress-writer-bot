# 3-Best-Products Listicle: same model split as the Recipe hybrid

## Goal
When a 3-best-products listicle run uses DeepInfra, split the writing across two models, the same way the Recipe hybrid does:

- **Mistral Small 24B** (`mistralai/Mistral-Small-24B-Instruct-2501`) handles the structured, accuracy-sensitive parts:
  - building the Amazon search phrases that pick the products
  - pros, cons and longer descriptions for the 3 featured products
  - repairs when another step returns unusable text
- **Meta Llama 3.1 8B** handles the prose:
  - the introduction
  - each product's short description and display title

The layout, prompts and the locked Listicle template stay exactly as they are. Only the model that answers each step changes.

## How it works today
- This template runs product by product during generation, because it needs live Amazon lookups. It does not use the paid batch path, which handles Recipe only.
- Every writing step uses the single provider and model chosen for the run. DeepInfra is not yet a live writing provider; it is only used for photo checks.

## What changes
1. Add DeepInfra as a live writing provider in the post writer.
2. Add a small tested routing helper that maps each listicle step to its model:
   `amazon-query`, `top3-extras` → Mistral Small 24B; `intro` and product description/title → Llama 3.1 8B.
3. If a Llama answer is empty, too short, or unreadable, retry that one step once with Mistral Small 24B on DeepInfra. Never fall back to direct DeepSeek.
4. Llama keeps the anti-loop settings already used for recipes: limited length and a repetition penalty.
5. In the Bulk page, choosing DeepInfra with this template shows "Llama 3.1 8B + Mistral Small 24B" and sends the same value it shows.
6. Record which model wrote each step, and the token usage per step, on each post. That lets us show the real cost split.

## Cost note
These calls run live at DeepInfra's normal rate, not the 20% batch discount, because product lookups happen during generation. Both models are among the cheapest available, so the cost should stay well under a cent per post. I'll measure it on a test run.

## Test run
After this is built, run 10 private posts on one listicle site. I'll report which model wrote each part, any repairs, and the actual cost.

## Technical details
- New `generate-post/listicle-models.ts` with `modelForListicleStep(label)` plus a `_test.ts` file covering each label and the repair rule.
- New `currentProvider === 'deepinfra'` branch in `generateWithAI` (OpenAI-compatible endpoint, `DEEPINFRA_API_KEY`). It applies only when `isListicleTop3`; other templates are unchanged.
- `generateProductContentCombined` passes a `modelOverride` from the helper.
- Bulk UI model display/submit uses the existing tested effective-model resolver, extended for `listicle_top3`.
- Add the AGENTS rule: listicle_top3 DeepInfra model routing lives in `listicle-models.ts`.
