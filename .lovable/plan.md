# Fix product names and copied Amazon wording (3-best-products listicle, Llama)

Only the 3-best-products listicle changes. Other templates stay untouched.

## 1. Names match their descriptions
- Write each product's name after its description is done, not before.
- The writer gets three things: Amazon's full name, the product facts (brand, type, "About this item" points), and the finished description. It's told to name the same item the description talks about. For a gift set, it names the set ("Tumbler and Tote Bag Set") or the main item the description is about.
- The name check now accepts an item word that appears in Amazon's name, the facts or the description. It also rejects a name whose item word doesn't appear in the description (for example "Tumbler" when the text is about a tote bag).

## 2. "Birthday Women" never appears
- A name made only of filler words (birthday, women, gift, year old, unique, etc.) is always rejected, including at the last step where we fall back to Amazon's own name.
- New last step: build the name from the item type in the facts plus one describing word (for example "Personalized Necklace" or "Lavender Scented Candle"). Amazon's raw wording is used only if it names a real item.

## 3. No Amazon wording copied in
- After each description is written, compare it with the Amazon name and the "About this item" points. If it repeats a long run of the same words (about 6 or more in a row), or lists recipients like "son, grandson, nephew", it's rewritten once on its own and told to use its own words.
- The writer prompt now says: use the facts, don't copy them word for word.
- Your custom description prompt stays exactly as saved.

## 4. Test
- Add checks for: a name whose item doesn't match its description is rejected, filler-only names are rejected, and a description copying a run of Amazon wording is flagged.
- Redo the same 5 Browens Gifts posts with Llama only. Keep their titles, web addresses and featured photos. Report the names and any problems left. The full 565-post run stays paused until you say "continue".

## Technical details
- `listicle-top3.ts`: extend `acceptProductName`/`acceptLooseProductName` with an optional `context` (facts + description). Add `nameMatchesDescription(name, desc)`, `isFillerOnlyName(name)`, `factFallbackName(product)` (uses `itemTypeWord`), and `copiesAmazonWording(desc, product)` (6-word shingle overlap with title/feature bullets, plus a recipient-list regex). Add tests in `listicle-top3_test.ts`.
- `index.ts`: in the tidy-titles step (around line 15470), pass the finished description into `askName` and the acceptance checks; replace the `cleanAmazonTitle` fallback with filler-guarded `factFallbackName`. In the description pass (around line 1483), redo descriptions flagged by `copiesAmazonWording` alongside the existing `descriptionDrifts` redo.
- Deploy `generate-post`, reset the 5 `rewrite_items`, run with `stop_after=5`.
