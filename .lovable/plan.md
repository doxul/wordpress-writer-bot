## Goal
The "net worth must be the same throughout the article" rule should apply only to net-worth mentions — NOT to the "Yearly Earnings & Salary" section, which is about annual income (typically $10M, $50M, etc.) and is supposed to be a different figure from the total net worth.

## Current behavior (root cause)
In `supabase/functions/generate-post/index.ts` there are two enforcement layers, and one of them is too aggressive:

1. Prompt instructions (lines 4780, 4839, 4863): tell the model "use this exact figure consistently throughout the entire article. Do NOT mention any other net worth figure or range." The model interprets this broadly and overwrites yearly salary numbers too.
2. Post-processing pass at line 7430 (`normalizeNetWorthMentions`): correctly scoped — only rewrites lines that contain "net worth".
3. Final HTML sanitizer at line 8560: rewrites EVERY `$X Million/Billion/Thousand` figure and every `$X – $Y` range across the WHOLE article to `headingFigure`. This wipes out yearly earnings numbers anywhere in the body.

So even when the AI writes "$80 million per year" in the Yearly Earnings & Salary section, layer 3 forcibly rewrites it to the total net worth.

## Implementation plan

1. Loosen the prompt instructions (lines 4780, 4839, 4863) so they explicitly exclude yearly earnings / salary / per-year / per-film / annual income figures. New wording (applied to all three prompt sites):
   > "The total net worth is exactly {headingFigure}. Use this exact figure whenever you mention net worth. This rule does NOT apply to yearly earnings, annual salary, per-film / per-project income, endorsement fees, or any other per-year figures — those should reflect realistic annual amounts and may differ from the total net worth."

2. Replace the blanket final sanitizer (lines 8560–8572) with a section-aware version:
   - Walk the article by sections (split on `<h2>` / `<h3>` headings).
   - Skip any section whose heading text matches `/yearly|annual|salary|earnings|per\s*(year|film|movie|episode|project|show|match|season)|income/i`.
   - For non-exempt sections, keep the existing behavior (force `$X` figures and ranges to `headingFigure`, then `dedupeWorthRange`).
   - Inside exempt sections, leave dollar figures untouched.

3. Keep layer 2 (`normalizeNetWorthMentions`, line 7430) as-is — it already only touches lines mentioning "net worth", which is correct.

4. Add a focused log line: `Final HTML sanitizer: skipped <N> earnings/salary section(s)` so we can verify on the next regenerated post.

5. Bump `BUILD_TAG` on `generate-post` and redeploy. Affected posts (Tom Cruise, Jackie Chan, Shah Rukh Khan, Mamoudou Athie, etc.) must be republished to take effect.

## Out of scope
- No template, frontend, or DB changes.
- No changes to the At a Glance row or net-worth heading box.
- No subject-specific rules.
