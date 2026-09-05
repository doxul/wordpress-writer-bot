# Fix: every dollar amount replaced by the net worth figure

## What is wrong on the Mark Zuckerberg page

The article states $245 billion (his net worth) in places where a completely different amount belongs:

- Winklevoss lawsuit "settled in 2008 with a $245 billion payout"
- Palo Alto home "purchased in 2011 for $245 billion"
- Kauai land "for $245 billion"
- San Francisco mansion and Lake Tahoe property both "$245 billion"

These are invented figures created after writing, not by the AI writer.

## Confirmed cause

The last clean-up step that runs before publishing forces the net worth figure onto **every** dollar amount in the article, in every section except the yearly earnings/salary section. An earlier clean-up step does this correctly — it only touches amounts on a line that actually mentions "net worth" — but the final step has no such restriction, so house prices, settlements and investments all get overwritten.

A second, smaller defect on the same page: "a $12. 7 million investment" — a paragraph break was inserted inside the number.

## The fix

1. Make the final clean-up step follow the same rule as the earlier one: only replace an amount when the sentence it sits in is actually about total/overall net worth. Amounts in sentences about homes, land, settlements, investments, salaries, donations or purchases are left exactly as written.
2. Keep the existing exemption for the earnings/salary section, and keep the tidy-up that formats raw numbers like $1000000 into $1 Million.
3. Tighten the paragraph splitter so it never breaks a number like "$12.7 million" (full stop followed by a space and a digit already handled in most cases — extend it to cover a currency amount immediately before the full stop).

## Repairing the live post

After the fix, the Mark Zuckerberg article still holds the wrong figures. Regenerating it is the reliable way to get correct amounts, since the original real numbers were destroyed. I will regenerate and republish that one post in place so its URL stays the same, then you can spot-check it.

Any other already-published post with the same symptom can be listed on request and handled the same way.

## Technical detail

- File: `supabase/functions/generate-post/index.ts`, final HTML sanitizer block (~line 12125). Replace the blanket `part.replace(rangeRe, headingFigure).replace(figRe, headingFigure)` with the sentence-scoped variant used by `normalizeLines` (~line 10525), applied per sentence rather than per line so a 3-sentence paragraph does not leak.
- Bump `BUILD_TAG` and redeploy `generate-post`.
- Republish via existing `publish-post` in-place update (same WordPress post ID / slug).
