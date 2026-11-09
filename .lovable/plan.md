# Fix off-topic product descriptions (3-best-products listicle)

## What's wrong
Product 5 on the 25-year-old woman post is "Makeup Bag with Fun Designs", but its description never mentions the makeup bag. Instead it suggests "tickets to a concert or a fun activity". The writer got an Amazon name that is mostly birthday keywords and couldn't tell what the item was, so it wrote general gift advice. The current checks only catch refusals and copied text, not descriptions that skip the item.

## Fix
1. **Tell the writer the actual item.** Along with Amazon's full name, give the writer a plain item hint (e.g. "makeup bag"), taken from the cleaned product name.
2. **Item check on every description.** A description passes only if it names the item, using a real item word from the product name (e.g. "makeup", "bag", "blanket", "mug"). It fails if it suggests a different gift ("consider gifting her an experience", "tickets", "instead of").
3. **Rewrite failures one at a time.** A product that fails is rewritten on its own with a direct instruction: describe this item and only this item, still following your prompt. If it fails twice, the product is swapped for a spare Amazon product.
4. **Test, deploy, redo the same 5 posts**, then list any description that still fails the check.

Your prompt, layout, names, pros/cons and the Top 3 cards stay unchanged.

## Technical details
- `listicle-top3.ts`: add `itemHint(name)` and `descriptionNamesItem(desc, name)` (item words = name words minus `GENERIC_NAME_WORDS`, plus simple singular/plural forms), plus a "suggests another gift" pattern. Add tests: the makeup-bag case fails; a real makeup-bag description passes.
- `index.ts` (listicle_top3 only): descriptions currently run alongside the name tidy step, so the check runs after tidy names are ready. Failing indexes get a single-product rewrite (hint + prompt), with spare-pool refill as the last resort.
- Deploy `generate-post`, reset the 5 rewrite items, and re-run with stop_after=5.
