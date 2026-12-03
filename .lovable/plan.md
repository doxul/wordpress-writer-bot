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

## Added: layout and new test run
5. **Bigger Amazon photo (+50%).** Photo box and image height 300px → 450px on desktop, 220px → 330px on small screens; width stays capped to the card.
6. **Buy on Amazon button spacing.** 50px above stays; space below changes 50px → 5px.
7. **New 50-post private test on QTPie** with Economy Lite, using 50 unused topics not used before. When it finishes, report: published/skipped (with reasons), WP IDs, how many posts went to the fix-up round and how many product fix-ups, input/output tokens and estimated cost per post, compared with the last 50-post run (38 of 38 posts fixed up, 921 fix-ups, ~12,740 input tokens/post).

Technical: `listicle-2027.ts` lines ~287–301 (`.l27-imgbox` height/max-height) and the Buy wrapper margin (`50px 0` → `50px 0 5px`); update `listicle-2027_test.ts` and the AGENTS.md style rule. Only new posts change.
