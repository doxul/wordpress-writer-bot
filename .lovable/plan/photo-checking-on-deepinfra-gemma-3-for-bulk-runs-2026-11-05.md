# Photo checking on DeepInfra (Gemma 3) for bulk runs

## Goal
Recipe and article photo checks stop using Lovable AI first. The new order is:
1. `google/gemma-3-12b-it` on DeepInfra (main)
2. `google/gemma-3-4b-it` on DeepInfra (backup)
3. Lovable AI (current Gemini models), used only if both Gemma models fail

The photo rules stay exactly as they are now: the relaxed recipe rule, the strict identity rule for people, the non-food block, and the query ladder. Templates and prompts are not touched.

## What changes
- **Photo checker order**: Gemma 12B is tried first. If it errors, times out, or returns something unreadable, Gemma 4B is tried. Lovable AI is called only after both fail. Z.ai runs keep their own order, with Gemma added in front of Lovable AI.
- **Answer handling**: Gemma sometimes wraps its JSON in extra text. The answer reader will pull out the `{ok, person, reason}` object. An unreadable answer counts as a failure and moves to the next model. It is never treated as a pass.
- **Stronger second opinion**: when the main check rejects a photo on identity, the existing re-check uses Gemma 12B again with stricter wording before it falls back to Gemini. This keeps the current two-step safety without defaulting to Lovable AI.
- **Saved verdicts**: the saved-verdict cache key will include the checker model, so old Gemini verdicts keep working and new Gemma verdicts are stored separately.
- **Tracking**: each post's photo record logs which model answered (gemma-12b / gemma-4b / lovable) and how many fallbacks happened, so the next status report can show the split and cost.

## Applying it to the 3 running bulk jobs
1. Pause the 3 running jobs safely, the same way as the model switch. The pause only takes effect between windows, and paid DeepInfra batches already returned stay saved.
2. Deploy the updated photo checker.
3. Resume all 3 from their saved positions. The next posts put together (including ones from already-returned batches) will use Gemma for photos straight away, because the photo check runs at publish time and not inside the paid text batch.
4. Check that each job is publishing again and that the new photo records show Gemma as the checker.

No posts are lost or re-billed, since the text batches are not resubmitted.

## Cost (estimate)
Gemma 3 12B on DeepInfra costs a fraction of a cent per thousand photo checks, compared with Gemini Flash Lite through Lovable AI. That is roughly 3–6 checks per post. I'll report the real split after the first ~100 posts.

## Technical details
- File: `supabase/functions/generate-post/index.ts`, `visionAttempt()` (~L2476): add a DeepInfra OpenAI-compatible call (`https://api.deepinfra.com/v1/openai/chat/completions`, `DEEPINFRA_API_KEY`) with an image `data:` URL, `temperature 0`, `max_tokens ~300`, and a 15s abort. No `response_format`, because Gemma may not support it, so parse JSON from the text.
- New tested helper `generate-post/vision-chain.ts`: model order, `parseVisionJson()`, and classifying failures (http/timeout/unparseable → next model). Add tests to `vision-chain_test.ts`.
- Constants: `DI_VISION_PRIMARY = 'google/gemma-3-12b-it'`, `DI_VISION_BACKUP = 'google/gemma-3-4b-it'`. Lovable models stay as last-resort constants.
- Diagnostics: add `vision_model_counts` to `image_diag`.
- Deploy `generate-post` only. `bulk-generate` doesn't need changes, because it calls generate-post for assembly.
- Pause/resume: set `status='paused'` on the 3 active jobs, then set `running` again after the deploy and trigger the watchdog. The batch tables and cursors are left as they are.
- Record the decision in `AGENTS.md`: photo checks run on DeepInfra Gemma first and Lovable AI last.
