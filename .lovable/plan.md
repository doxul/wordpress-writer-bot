# GLM 5.3 Flash reasoning level and the stuck Angfintech job

## What I found

Angfintech job (499 topics, Z.ai GLM 5.3 Flash, Info List template): 0 published, 0 failed, still on topic 1.

1. Main cause: the Z.ai account has no balance. Every call is answered with
   "Insufficient balance or no resource package. Please recharge." (Z.ai code 1113).
   No article text is ever written, so nothing can be published.
2. The app reads that answer as "rate limit, try again later", so it kept retrying each topic
   (attempt 5 of 6, 45-second waits) instead of stopping and telling you the real reason.
3. Why you see "reasoning max": the structured (JSON) step asks GLM 5.3 Flash to switch thinking
   off, which this model refuses ("cannot be disabled; please use low, high, or max"). The app
   then retries that step at max. Writing steps start at high but also jump to max whenever a
   call fails. So max is a retry side effect, not the intended setting.

Nothing in the app can fix point 1: the Z.ai account needs a top-up (or the job has to run on
another provider such as DeepInfra) before any post will publish.

## Changes

1. Reasoning level for Bulk Generate with GLM 5.3 Flash
   - Writing steps (intro, article sections): high. This is Z.ai's middle level (the only choices
     are low, high, max) and suits long-form SEO text.
   - Structured and lookup steps (JSON, facts, extraction): low instead of "thinking off", which
     removes the refused call and the jump to max.
   - No automatic jump to max in bulk runs. A failed call is retried once at the same level; a
     too-short article is retried once at high.
2. Clear stop when the Z.ai balance is empty
   - Recognise the "Insufficient balance" answer as a balance problem, not a rate limit: no
     retries, no cooldown loop.
   - The bulk job pauses at once with the message "Z.ai balance is empty — top up, then Resume",
     keeping its position so no topic is lost or marked failed.
3. Angfintech job
   - Left paused at topic 1 with all 499 topics intact. After the Z.ai top-up, Resume continues
     from the start with the new reasoning level.

Prompts, templates and article layout are not touched.

## Technical details

- `supabase/functions/generate-post/index.ts`: move `zaiTuning` into a small tested helper
  (`generate-post/zai-tuning.ts`). For models with always-on thinking (glm-5.3*), JSON mode
  returns `reasoning_effort: 'low'` rather than `thinking: disabled`. Accept a request flag from
  bulk-generate that caps effort at `high` and disables the max escalation in `generateWithAI`
  (lines ~5074–5110) and the JSON path (~4524). Single-post generation keeps current behaviour
  except for the JSON 400 fix.
- Map Z.ai 429 with code 1113 (and 402) to a distinct "Z.ai balance exhausted" error;
  `zaiFetchWithRetry` must not back off on it.
- `supabase/functions/bulk-generate/index.ts`: exclude that error from `isRateLimitError`, and
  pause the job immediately (same pattern as the "WordPress refused" pause near line 3117) with
  `current_index` unchanged.
- Tests: effort per label/JSON mode/model, bulk cap never returns max, balance-error
  classification. Deploy `generate-post` and `bulk-generate`.
- Not yet confirmed: whether the older free GLM 4.x models accept "thinking off"; their behaviour
  stays as it is.

## Optional ideas

- A reasoning selector (low / high) on the Bulk Generate tab for Z.ai, if you want to trade
  quality for cost per job.
