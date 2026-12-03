# Full-sentence pros in Listicle 2027 repairs

## Goal
New Listicle 2027 posts should not publish fragment pros like "Real rose". Short pros get rewritten as full sentences in the existing repair batch, e.g. "It's a real rose that lasts for years."

## What changes
- Cons already have a quality check that rejects anything under 4 words or ending on a dangling word. Pros have no check, which is why "Real rose" got through.
- Add the same kind of check for pros. A pro is weak when it:
  - has fewer than 4 words ("Real rose", "Soft fabric"), or
  - ends on a dangling word ("and", "with", "for"...), or
  - repeats another pro on the same product.
- Weak pros are dropped. If fewer than 2 good pros remain, the product goes to the repair batch, using the same rule cons follow now (pass minimum stays 2 pros / 2 cons, target stays 3–4 / 2–3).
- The writing and repair prompts get one extra line: each pro is a complete, specific sentence of at least 5 words about this product, not a 2–3 word label.
- If a product still has fewer than 2 good pros after the one repair round, the current fallback rules apply. There are no live top-ups, so costs stay at batch rate.

## Not changing
- Layout, pill styles, numbering, button and template structure.
- Posts already published, including p=4974. Only new posts are affected.
- Cons rules, description rules and other templates.

## Cost note
Repairs will increase a little, but only for products with fragment pros. These are usually a few per post, and the repair batch already handles them alongside cons.

## Technical details
- `supabase/functions/generate-post/listicle-economy.ts`: add `isWeakPro` and `cleanPros(pros)` (word count < 4, dangling end, dedupe via `norm`). Apply them wherever `cleanCons` is applied, so `extrasShort` picks up thin pros automatically.
- Prompt lines in the economy prose/structured and repair builders: add the full-sentence pro instruction.
- Tests in `listicle-economy_test.ts`: "Real rose" is weak, "It's a real rose that lasts" passes, a dangling end is weak, and a product with 1 good pro triggers `extrasShort`.
- Add an AGENTS.md rule in generate-post, then deploy `generate-post` and `bulk-generate`.
- Verify with a small private QTPie test (5 posts) and report how many pros entered repair.
