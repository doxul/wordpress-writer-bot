# Switch writing and photo checking to Z.ai's free models

## What the pricing page actually says

Z.ai lists these at $0 for input, cached input and output — permanently, no plan and no credits needed:

| Model | Job | Cost |
| --- | --- | --- |
| GLM-4.7-Flash | Writing and fact extraction | Free |
| GLM-4.5-Flash | Backstop only | Free |
| GLM-4.6V-Flash | Photo checking (vision) | Free |
| GLM-5.3-Flash (today's model) | Paid fallback only | $0.075 in / $0.25 out per 1M |

GLM-4.7-Flash is the newer generation and the right choice for articles; GLM-4.5-Flash is a generation behind and stays only as a manual option. Z.ai's built-in web search is $0.01 per use — we don't use it, and won't; research stays on the existing Google/Wikipedia/Searlo cascade.

The one real risk is that Z.ai publishes no rate limits for the free models, so a large bulk run can get throttled. The plan handles that explicitly.

## What changes

1. **Make GLM-4.7-Flash the default Z.ai writing model** in the bulk generator and the single-post generator. GLM-5.3-Flash stays in the list.
2. **Photo checking moves to the free vision model** GLM-4.6V-Flash. Same prompt, same accept/reject rules, same hot-linking — only the model behind the check changes.
3. **Quality protection.** Writing calls run with deep reasoning on the free model. Any article whose section comes back short, malformed, or fails the existing quality checks is retried once on the free model at the deepest reasoning setting, and if it still fails, that single call is re-run on the paid GLM-5.3-Flash. So no article ships weaker than today.
4. **Throttle protection.** Free-tier rate-limit responses get honoured backoff (Retry-After, otherwise exponential with jitter) and a reduced parallel count for that batch; if the free tier keeps refusing, that article falls through to the paid model rather than stalling the run. Every fallback is counted so we can see how often it happens.
5. **Nothing else moves.** No template, prompt text, layout, research step, or Searlo change.

## Verification before we commit

Keep the current run paused, produce a **30-article** test batch on GLM-4.7-Flash, then report side by side against the last GLM-5.3-Flash articles:

- Word count per article and per section (fail if average moves more than 5%).
- At-a-Glance row fill rate and bio detail completeness.
- Heading structure, paragraph splitting, FAQ formatting.
- Featured-image hit rate (free vision model vs. paid).
- Paid fallbacks used, and the resulting cost (target: near zero).
- Time per article.

If any of those regress, roll the default back to GLM-5.3-Flash — it's a one-line change — and report which check failed.

## Technical notes

- `src/types/index.ts`: `ZaiModel` gains `'glm-4.5-flash'`.
- `src/components/bulk/BulkGenerator.tsx` and `src/components/generate/GenerateForm.tsx`: reorder so GLM-4.7-Flash is labelled Recommended and is the default for `provider === 'zai'`; add GLM-4.5-Flash as an option.
- `supabase/functions/generate-post/index.ts`: `ZAI_VISION_MODEL` → `glm-4.6v-flash`; `ZAI_FACTS_FALLBACK` → `glm-4.7-flash`; extend `zaiTuning` so `thinking`/`reasoning_effort` are set per model family (4.7-Flash accepts the same fields); add a paid-model last-resort inside the existing escalation ladder at the `runZai` retry site, and count fallbacks into `token_usage._models`.
- `supabase/functions/bulk-generate/index.ts`: keep the concurrency ladder, but step down on Z.ai 429s from the free tier rather than treating them as failures.
- `BUILD_TAG` / `BULK_BUILD_TAG` bumped and both functions redeployed.
