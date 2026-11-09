# Product names taken from Amazon's own wording

Applies only to the 3-best-products listicle.

## Why #5 said "My Green Thumb Companion"
The writer was told to write a short, natural product name. It made up a new name ("Companion") instead of using the Amazon name, which already contains "Stainless Steel Insulated Travel Tumbler for Gardeners".

## Change
1. **Pick, don't invent:** the writer gets the full Amazon product name and must return the most relevant, grammatically correct part of it, e.g. "Stainless Steel Insulated Travel Tumbler for Gardeners". It can only drop words, never add or replace them (it may fix capital letters).
2. **Hard check:** every word in the writer's answer must appear in the Amazon name. If any word doesn't, or the answer is empty or too long, use the cleaned Amazon name instead. A made-up name like "My Green Thumb Companion" would be rejected automatically.
3. Keep the existing rules: no ALL CAPS, no "gift/gifts", and no occasion strings like "Christmas Mothers Day Birthday" when a better part of the name exists.
4. **Test:** redo the grandpa gardening, mom yoga and dad woodworking posts as private posts and list all 30 names next to their Amazon names.

Note: the 3 test posts started just before this message use the previous wording rule and may still contain invented names; they will be superseded by this re-run.

## Technical details
- New tested helper in `generate-post/listicle-top3.ts`: `nameFromAmazonTitle(candidate, amazonTitle)` returns the candidate only if all its word tokens (case-insensitive, ignoring punctuation) are in the Amazon title and it has 2–12 words, otherwise null; plus ALL CAPS → Title Case. Tests cover the tumbler example (accepted) and "My Green Thumb Companion" (rejected).
- Update the `top3-title` prompt in `generate-post/index.ts` to "extract, do not add words", and fall back to `cleanAmazonTitle` when the helper returns null.
