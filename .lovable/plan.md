Investigation result

The short posts are not caused by Amazon lacking products.

For the affected live posts:
- `best rated mascara for volume and length` rendered Top 9.
- `best hairdryer for curly hair` rendered Top 9.
- `best body lotion for sensitive skin` rendered Top 8.

The saved post records were created around 11:25-11:28, and the nearby generator logs show repeated Mistral 429 rate-limit errors plus product-generation failures like:

```text
Mistral AI 429 after retries
Description-only retry failed: Rate limits exceeded
Skipping product — could not generate description
```

So the flow was:

```text
Amazon search found/selected products
        ↓
AI generated descriptions/titles for each product
        ↓
Mistral rate-limited some product description calls
        ↓
Those products were marked skipped
        ↓
Final HTML rendered only the kept products: 8 or 9 instead of 10
```

There is also strong evidence those runs used the older deployed generator path, not the latest safety changes:
- The logs show the old message `Selected 10 final unique real products`.
- The current source now logs spare/refill details, but those logs are absent in the affected run.
- The logs do not show the newer deterministic fallback message.
- The affected posts were created before/while the latest product-fill safeguards were not active for those runs.

Plan to make this impossible going forward

1. Enforce a hard 10-product render guarantee
   - In `generate-post`, after batched AI generation and refill attempts, if any product slot is still skipped, fill it from the already-selected Amazon product using deterministic fallback content.
   - This means AI rate limits can reduce description quality, but never reduce the product count when valid Amazon products exist.

2. Add a final pre-render guard
   - Right before building `productBlocks`, check `keptResults.length`.
   - If it is below `itemCount`, convert remaining valid `finalProducts` into renderable results with:
     - cleaned Amazon title
     - deterministic fallback description
     - original Amazon image/link

3. Reduce product AI rate-limit pressure
   - Lower concurrent per-product fallback calls for Mistral from 4 to a safer value.
   - Keep the batched product call, but prevent fallback retries from stampeding Mistral when the provider is already rate-limited.

4. Add unmistakable version logging
   - Add a startup/listicle log like `LISTICLE-SAFETY-V2 active`.
   - Add a final count log showing:
     - requested count
     - Amazon candidates
     - valid candidates
     - AI-generated count
     - deterministic fallback count
     - rendered count

5. Verify with the same keywords
   - Test generation for:
     - `best rated mascara for volume and length`
     - `best hairdryer for curly hair`
     - `best body lotion for sensitive skin`
   - Confirm logs show the cleaned Amazon query and final rendered count is 10.

Expected outcome

Future listicle posts should publish 10 products as long as Amazon returns at least 10 valid product results. If Mistral rate-limits again, the affected slots will use safe fallback descriptions instead of disappearing.