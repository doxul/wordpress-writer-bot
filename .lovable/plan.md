# Move writing and photo checking to Z.ai GLM-5.3-Flash, keep Searlo for search

## The decision, in numbers

| Job | Today | Z.ai | Verdict |
| --- | --- | --- | --- |
| Writing a post (~18k tokens) | Mistral 8B, ~$0.0018 | GLM-5.3-Flash bundle: $9.90 / 100M tokens ≈ 5,500 posts | Z.ai — same cost, stronger model, no free-tier throttling |
| Photo checking | separate vision call | same bundle tokens (5.3-Flash reads images) | Z.ai — effectively free |
| Web search (11–12 per post) | Searlo, ~$0.006/post | $0.01 per search ≈ $0.12/post | Keep Searlo — 20× cheaper |

Buy the $9.90 GLM-5.3-Flash trial bundle (100M tokens, 3 months, one per account). Nothing about templates, prompts, layout or the Searlo cascade changes.

## What changes

1. **Add GLM-5.3-Flash as a model option** wherever Z.ai already appears: the Bulk Generate provider dropdown, the single-post generator, and the facts-model picker. GLM-4.7-Flash stays in the list as the free fallback.
2. **Make it the default Z.ai model**, since the paid bundle removes the rate-limit wall that is currently stalling runs.
3. **Rate-limit handling.** The current run dies on repeated 429s. Add proper backoff on Z.ai calls: honour any `Retry-After`, otherwise exponential backoff with jitter, cap the attempts, and reduce how many calls a single post fires in parallel so one post cannot trip the limit by itself. A run that exhausts its retries parks the topic and reports it rather than looping.
4. **Photo checking through Z.ai.** The image-validation vision call gets a Z.ai path using GLM-5.3-Flash (multimodal), selected when the run's provider is Z.ai. Same prompt, same accept/reject rules, same hot-linking — only the model behind the check changes. Falls back to today's vision provider if Z.ai returns an error.
5. **Searlo untouched.** Same cascade, same order, same budget of 12 credits per post.

## Technical detail

- `supabase/functions/generate-post/index.ts`: the two existing Z.ai branches (`https://api.z.ai/api/paas/v4/chat/completions`) gain `glm-5.3-flash` as a valid model and a shared retry wrapper for 429/5xx; 401/402 stay terminal and surface as-is. Vision path: image passed as an image content part on the same endpoint.
- `src/types/index.ts`: `ZaiModel` becomes `'glm-4.7-flash' | 'glm-5.3-flash'`.
- `src/components/bulk/BulkGenerator.tsx` and the single-post generator: add the model to `zaiModels` and to the facts-model list; default Z.ai selection becomes GLM-5.3-Flash.
- No database or schema change — `zai` is already an allowed provider.

## Verification

Run one post on GLM-5.3-Flash, then a 5-topic bulk run, and report: zero rate-limit failures, tokens used per post (to confirm the ~5,500-post bundle estimate), Searlo credits per post unchanged, and the photo picked with its source and dimensions.
