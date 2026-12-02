# Topic cleanup: six fixes from the last keyword add

## What goes wrong today and the fix

1. **"gifts for mothers on mothers day" and "gifts for mother on mothers day" both kept.** The duplicate check only catches exact matches after cleanup. Fix: a second comparison that treats singular and plural (mother/mothers, man/men) and "mother's"/"mothers" as the same word. Word order and small words like "for" and "from" still count, so "gifts from daughter" and "gifts for daughter" stay separate, as do boyfriend and girlfriend. The first one is kept and the other is removed as "duplicate after fixing".

2. **"teacher gifts for teacher appreciation" and "man gifts for men".** The recipient word is repeated before and after "gifts for". Fix: when the word before "gifts" is the same recipient as the one after "for" (singular or plural), drop the first one. This gives "gifts for teacher appreciation" and "gifts for men". The change shows under **Fixed**.

3. **"how to make a bow ribbon for gifts".** Questions and how-to topics don't suit affiliate posts. Fix: remove keywords that start with how, why, what, when, where, who, which, can, should, is, are, do or does, with the reason "question / how-to". "What to get…" keywords are also removed. You can still tick any of them back in on the review screen.

4. **"carakitonline surgery recovery luxe gifts for recovery".** This has a store or brand name stuck in front and doesn't read as a sentence. Fix: tell the AI check to flag store or website names joined onto a keyword, and keyword salad with no sentence structure, as nonsense. A rule also flags glued shop names ending in online, shop, store or co. If the AI can rewrite the keyword without changing what it means (for example "surgery recovery gifts"), it shows under Fixed. If not, it is removed.

5. **"best gifts for mother inlaw".** An earlier compound-word fix joins "in law" into "inlaw". Fix: always write it as "in-law" ("mother-in-law", "in-laws"). "Step dads" still becomes "stepdads".

6. **AI wording check.** Tell the AI to also report repeated recipients and awkward wording, and to suggest a shorter natural version. The existing safety check still rejects any suggested change that loses a meaningful word, and keeps the original instead.

Nothing changes for topics already on your lists until you press "Clean up topics". Bulk generation and templates stay as they are.

## Technical details

- `topic-rules.ts`:
  - The `in[ -]*laws?` replacement outputs the hyphenated form.
  - New `dropRepeatedRecipient()` handles the `X gifts for X…` pattern, comparing singular and plural forms through the existing inflection map.
  - New `questionReason()` handles questions and how-to keywords.
  - New `fuzzyKey()` uses meaning tokens with order kept, singular forms and no apostrophes, and only singularizes words. The duplicate check in `applyRules` and `applyAiReviews` uses `fuzzyKey`.
  - Glued shop-name check: a single token ending in online/shop/store at the start of the keyword gets the reason "review: brand prefix", which is then sent to the AI.
- `topic-decisions.ts` `qualityPrompt`: add rules for questions, brand prefixes, repeated recipients and grammatical sense.
- Add tests to `topic-rules_test.ts` and `topic-decisions_test.ts` for each of the six examples, plus guards for from/for, boyfriend/girlfriend and stepdads.
- Redeploy `topic-quality`, then run a live test on these six keywords.
