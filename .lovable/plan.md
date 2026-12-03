# Fewer repairs for Listicle 2027 (relaxed checks + 2/2 minimum)

## Goal
Most posts should skip the fix-up round. A product passes with at least 2 pros and 2 cons, and cons are no longer rejected just for missing a word from a short list.

## What changes
1. **New minimum: 2 pros and 2 cons.** A product with 2+ pros and 2+ cons passes and is never sent for fix-up. The writer is still asked for 3–4 pros and 2–3 cons, so most cards stay richer.
2. **Looser con check (option 2).** A con is still dropped if it starts with "Check / Verify / Make sure", is under 4 words, ends mid-sentence, starts like praise ("Perfect for…"), or repeats a pro. It is no longer dropped only because it lacks a word like "heavy" or "expensive" — the drawback word list is widened and used only as a tie-breaker for praise-sounding sentences.
3. **4-item threshold stays.** A post goes to the fix-up round only when 4+ products fall below 2 pros / 2 cons or have a broken description.
4. Existing posts and the running/finished jobs are untouched; applies to new runs.

## Verify
- Replay the 50-post run's saved first-pass output through the new checks and report how many of the 38 posts would still need fix-ups (expected: far fewer than 38).
- Run a private 10-post QTPie test with Economy Lite and report repairs, pros/cons counts and cost.

## Technical details
- `generate-post/listicle-economy.ts`: `MIN_PROS` 3→2 (`MIN_CONS` stays 2); in `isWeakCon` drop the final `!DRAWBACK.test(c)` rejection, keep it only combined with `PRAISE_START`; widen `DRAWBACK` (e.g. "takes", "uneven", "thin", "short", "slight", "occasionally", "some users", "price").
- Prompts keep asking for 3–4 / 2–3.
- Update `listicle-economy_test.ts`: 2/2 passes `extrasShort`, 2/1 fails; a plain drawback sentence without a list word passes; "Check size" and praise cons still fail.
- Update AGENTS.md pros/cons rule; deploy `generate-post`.
