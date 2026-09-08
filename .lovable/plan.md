# Go back to paid GLM-5.3-Flash and redo the free-model articles

## What I found

The paused run (topic 1,802 of 10,521) is set to the free model for both writing and facts. It produced **24 live articles** between 08:36 and 10:36 today, WordPress IDs 125959–125984 — which includes all three you flagged (125962 Debbie Gallagher, 125949 is from an earlier run, 125972 Anya Banerjee). Everything before 08:36 was written on paid GLM-5.3-Flash.

One honest caveat: I have not proven the free model caused those three defects. Fictional-character detection, the name-correction/skip check and the social-profile lookup are all separate research steps that run before writing, and they are the same code on either model — a weaker model can garble the output of those steps, but it can't be the whole story for a missed duplicate. So the plan reverts the model as you asked *and* verifies each of the three defects on the regenerated articles, rather than assuming they disappear.

## What changes

1. **Writing and fact extraction go back to paid GLM-5.3-Flash** — the default in the bulk generator, the single-post generator, and the paused job itself.
2. **Photo checking goes back to the paid vision model** as it was before, with the Lovable fallback behind it.
3. **The free models stay selectable** in the dropdowns, clearly labelled as free/experimental, but nothing selects them automatically.
4. **The pacing goes back to the faster ladder** (2 → 3 → 4 → 6) that the paid tier handled comfortably, so the run returns to roughly 40 seconds per article instead of 110.
5. **The 24 free-model articles are regenerated on paid and replaced in place** — same WordPress post IDs, same URLs, same scheduled state. Nothing new is created and nothing is deleted, so no duplicate URLs appear.
6. **The run resumes from 1,802** on the paid model afterwards.

## Checking the three defects you named

After the regeneration I'll report, per article:

- **Debbie Gallagher (125962)** — must come back as a fictional character: character-style fact box, no invented personal net worth, article about the character and the actress who plays her.
- **The Charlie Kirk one (125949-adjacent topic)** — must either be corrected to Charlie Kirk and skipped as an existing article, or, if the correction rules deliberately refuse it, I'll tell you exactly which rule refused it and why.
- **Anya Banerjee (125972)** — social profile links must resolve to that person, or be omitted rather than guessed.

If any of the three is still wrong on the paid model, that's a research-logic bug rather than the model, and I'll come back with a separate fix for it instead of quietly leaving it.

## Technical notes

- `supabase/functions/generate-post/index.ts`: `ZAI_VISION_MODEL` back to `glm-5.3-flash` (Lovable AI stays as the final fallback); `ZAI_FACTS_FALLBACK` back to `glm-5.3-flash`. Keep `zaiFetchWithRetry` and the reasoning-escalation ladder — they help on the paid tier too — and keep the paid-fallback counters (they'll simply read zero).
- `src/components/bulk/BulkGenerator.tsx`, `src/components/generate/GenerateForm.tsx`: default for `provider === 'zai'` back to `glm-5.3-flash`, labelled Recommended; GLM-4.7-Flash / GLM-4.5-Flash remain in the list marked free/experimental.
- `supabase/functions/bulk-generate/index.ts`: restore `CONCURRENCY_LADDER = [2, 3, 4, 6]` with the provider ceiling for Z.ai, drop the free-tier-only start-at-1 / cooldown-doubling branch; keep the lease/fencing/watchdog recovery work untouched.
- Job `988d5ba4-867f-477d-a12f-17dd1cad47aa`: set `ai_model` and `facts_model` to `glm-5.3-flash` before resuming.
- Regeneration: call `generate-post` for each of the 24 posts with its existing `wordpress_post_id`, then update the same WordPress post via the existing update path in `publish-post` (no new post creation), and overwrite the matching `posts` row.
- Bump `BUILD_TAG` and `BULK_BUILD_TAG`; redeploy `generate-post` and `bulk-generate`. No template, prompt, layout, schema or Searlo-cascade changes.
