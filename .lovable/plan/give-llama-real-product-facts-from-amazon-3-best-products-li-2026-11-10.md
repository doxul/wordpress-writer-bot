# Give Llama real product facts from Amazon (3-best-products listicle only)

## What we found
- Amazon already sends us each product's **feature bullets** (the "About this item" points), but the writer never sees them. It only gets a shortened Amazon name. When that name is just birthday keywords ("80th Birthday Gifts for Women…"), Llama has to guess what the item is, so it drifts (the "Decorative Mug" written up as a photo album).
- We also ask Amazon for basic product info but throw it away.

## What Amazon can give us (no extra searches, same request)
- **Feature bullets** – 3-6 lines on what it is, materials, what's included, how it's used. Most useful by far.
- **Brand** – so the writer can mention it cleanly instead of copying a keyword-stuffed name.
- **Product type / category** (e.g. "Kitchen", "Apparel", "Toy") – a plain hint of what the item actually is.
- **Basic specs** – colour, size, item count (e.g. "set of 2", "20 oz").
- **Star rating and review count** when Amazon provides them (often blank for our account; used only if present).

Amazon's API does not give us full customer reviews or the long product description, so these are what's available.

## Changes
1. Ask Amazon for brand and product type alongside what we already get, and keep the colour/size/count we already receive.
2. For each product, send the writer a short fact sheet: cleaned name, brand, product type, up to 5 feature bullets (trimmed, keyword spam removed), and key specs.
3. Tell Llama: describe only what the fact sheet says, say what the item is in the first sentence, explain why it suits the post's recipient/keyword, never invent features. Your custom prompt stays as the main instruction; the fact sheet is added under it.
4. Add a check: if a description doesn't mention the item's type word (mug, blanket, tumbler…) from the fact sheet, rewrite that one product alone, once.
5. Same fact sheet goes to the product-name step so names say what the item is.
6. Keep small batches (current chunk size); fact sheets are short so cost rises only slightly (estimate ~$0.0005-0.0006 per post vs ~$0.0004 now).
7. Rewrite the same 5 Browens Gifts test posts with Llama only and report.

Only the 3-best-products listicle changes; other templates untouched.

## Technical details
- `searchAmazon`: add `ItemInfo.ByLineInfo`, `ItemInfo.Classifications` resources; map `brand`, `productGroup`, `binding`, and `ProductInfo` color/size/unitCount onto `AmazonProduct` (optional fields).
- New tested helper in `listicle-top3.ts`: `productFactSheet(product)` – dedupes bullets, strips gift/occasion filler, caps ~400 chars; `itemTypeWord(product)` for the drift check.
- Use fact sheet in the listicle_top3 description chunk prompt (in place of bare `AMAZON_TITLE`) and in the tidy-name step; add drift check + single-product retry.
- Tests: fact sheet output, filler removal, drift check catches "photo album" text for a mug.
