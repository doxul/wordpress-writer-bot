# 3-best-products listicle: better product names

## Problem
Product names are built only from words in Amazon's name. Many Amazon names for gifts are mostly keywords ("80th Birthday Gifts for Women Her Cool 80 Year Old..."). After the clean-up removes words like "gift" and "birthday", what's left is a poor name like "Birthday Women", and sometimes two products end up with the same name.

## New approach
The writer reads Amazon's full product name together with the post title and writes a short, natural name, 3 to 8 words, that says what the item actually is. For example:
- "80th Birthday Gifts for Women Her Cool 80 Year Old Birthday Gifts for Women Tumbler" becomes "80th Birthday Insulated Tumbler for Her"
- "Plush Coral Fleece Vintage 1988 Sole Text Socks" becomes "Vintage 1988 Fleece Socks"

Safeguards, so names stay true to the product and don't come out invented like "My Green Thumb Companion":
- The name must include the item itself, taken from Amazon's name (tumbler, socks, blanket, bracelet, mug, and so on). Words describing the item can be rephrased to fit the post.
- No made-up nicknames, no brand codes, no sizes, no ALL CAPS, and no copying the post title.
- All 10 names in a post must be different. Any repeat is rewritten once, and if it still repeats, the name falls back to the cleaned Amazon name.
- If the writer's name fails these rules, it gets one retry, then falls back to the cleaned Amazon name.

## Steps
1. Update the product-name step and its checks.
2. Add tests using the bad names from the 5 posts: "Birthday Women" is rejected, a duplicate name is rejected, and "Tumbler for Her" is accepted when Amazon's name has "Tumbler".
3. Deploy, then redo the same 5 Browens Gifts posts again and send you the new names.
4. Once you approve the names, start the full run of the remaining 565 posts in groups of 100, pausing after each group.

## Technical
- `listicle-top3.ts`: replace `nameFromAmazonTitle` with `acceptProductName(candidate, amazonTitle, topic, taken)`. It requires at least one head noun shared with the Amazon title from a product-noun list (with a fallback to the last non-stopword noun of the Amazon title), 3 to 8 words, no `gift`/`gifts`, not equal to the topic, not in `taken`, and runs `fixCaps`.
- `index.ts` tidy step: the prompt includes the full Amazon title and the post title. Names are assigned in order so `taken` can enforce uniqueness, with one retry and then a `cleanAmazonTitle` fallback.
- This replaces the earlier rule that names may use only Amazon's words, so the AGENTS.md note will be updated.
