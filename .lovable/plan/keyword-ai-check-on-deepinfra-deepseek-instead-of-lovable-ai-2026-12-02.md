# Keyword AI check on DeepInfra (DeepSeek) instead of Lovable AI

## What changes
- The keyword check in the Topics tab (Add and "Clean up topics") sends its AI review to **DeepSeek V4 Flash on DeepInfra**, using your existing DeepInfra account. It no longer uses Lovable AI credits.
- Keywords like "carakitonline surgery recovery luxe gifts for recovery" get the AI review again: they are either rewritten to a clean phrase or removed as a store-name or nonsense keyword.
- Llama 3.2 1B is not used for this. It is too weak to judge niche fit and grammar safely, and on DeepSeek a 100-keyword check costs a small fraction of a cent.
- If DeepInfra fails, the current safe fallback stays: the keywords get the basic checks only and are marked "not AI-checked". Nothing is removed by mistake.
- The site-niche suggestion uses the same DeepInfra model.

## Technical details
- `topic-quality/index.ts`: replace `streamResponse` (Lovable Gateway) in `ask()` with a fetch to `https://api.deepinfra.com/v1/openai/chat/completions` using `DEEPINFRA_API_KEY`:
  - model `deepseek-ai/DeepSeek-V4-Flash-0731`, temperature 0
  - `response_format: { type: 'json_object' }` when structured
  - 40s timeout
- Keep `parseJson` + `applyAiReviews` unchanged. Zod validation already rejects malformed reviews, and those keywords are kept for review.
- Errors become `aiError` (rules-only fallback), as before.
- Redeploy, then live-test the six reported keywords plus the carakitonline case.
- AGENTS.md: the topic-quality AI check runs on DeepInfra DeepSeek because the Lovable credits ran out.
