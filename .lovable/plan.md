# Lower GLM 5.3 Flash reasoning in Bulk Generate

## What I found

- Z.ai offers only three levels for GLM 5.3 Flash: low, high, max. Thinking cannot be switched off.
- Writing steps already start at high, but every failed call jumps to max.
- The structured (JSON) step asks for "thinking off", which the model refuses, so that step is
  retried at max on every post. This is why the job shows "reasoning max".
- Angfintech job (499 topics): 0 published, still on topic 1, all topics intact. Z.ai answers
  every call with "Insufficient balance or no resource package. Please recharge." The app treats
  that as a rate limit and keeps retrying. No post can publish on Z.ai until the account is
  topped up; that step is yours and is not part of this plan.

## Changes

1. Writing steps (intro, article sections) in Bulk Generate with GLM 5.3 Flash: high.
2. Structured and lookup steps (JSON, facts, extraction): low instead of "thinking off".
3. No automatic jump to max in bulk runs: a failed call is retried once at the same level, and a
   too-short article is retried once at high.

Prompts, templates, article layout and the paused Angfintech job are not touched. After the Z.ai
top-up, Resume runs the job from topic 1 with the new level.

## Technical details

- Move `zaiTuning` from `supabase/functions/generate-post/index.ts` into a tested helper
  `generate-post/zai-tuning.ts`. For glm-5.3 models JSON mode returns `reasoning_effort: 'low'`
  rather than `thinking: disabled`.
- bulk-generate passes a flag to generate-post that caps effort at `high` and disables the max
  escalation in `generateWithAI` (~lines 5074–5110) and the JSON path (~4524). Single-post
  generation keeps its current behaviour apart from the JSON fix.
- Tests: effort per label, JSON mode and model; bulk cap never returns max. Deploy
  `generate-post` and `bulk-generate`.
- Not confirmed: whether the free GLM 4.x models accept "thinking off"; they stay as they are.

## Optional ideas

- Pause a bulk job at once with "Z.ai balance is empty — top up, then Resume" instead of the
  retry loop, keeping its position.
- A low / high reasoning selector on the Bulk Generate tab for Z.ai.
