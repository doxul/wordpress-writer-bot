## Findings

The two examples are confirmed in the saved posts and live HTML:

- `best chapstick for dry and cracked lips` → 9 products
- `best eye creams for mature skin` → 6 products

This is not an Amazon shortage in the recent logs. The generator is selecting 10 real products, then products are being dropped during product-description generation.

### Root cause

`generate-post` still has a fallback path that can explode back into many separate Mistral calls under load:

1. The batched product call can partially fail or parse weak blocks.
2. Missing products go to `fallbackOne`.
3. `fallbackOne` calls `generateProductContentCombined`.
4. `generateProductContentCombined` may call Mistral again for description-only retry and again for title rewrite.
5. With bulk generation running 2 topics in parallel and product fallback concurrency at 4, this can create a burst of Mistral requests.
6. Mistral returns 429 rate-limit errors, and after retries the product is marked skipped.
7. The final renderer filters skipped products, so posts publish as Top 6, Top 7, Top 9, etc.

Recent logs show exactly this pattern:

- repeated `Mistral 429` warnings
- `Combined call yielded weak description (0 chars)`
- `Skipping product — could not generate description`
- `Dropped 1 product(s) with unusable AI descriptions; rendering 9`

The previous spare-pool fix helps only when the spare refill call succeeds. Under rate limits, spare refill can fail too, so missing products still happen.

## Plan to fix

Edit only `supabase/functions/generate-post/index.ts`.

### 1. Stop dropping products when AI description retry fails

Change `generateProductContentCombined` so it always returns a usable fallback description when Mistral is rate-limited or returns an empty description.

Fallback text will be deterministic and based on the product title + topic, for example:

```text
This [clean product title] is a relevant option for shoppers comparing [topic]. It keeps the focus on the product type and gives the list a complete, useful recommendation instead of dropping the item.
```

This avoids placeholders and preserves 10 products while still using AI descriptions whenever available.

### 2. Avoid extra title-rewrite calls during rate limits

If the combined product call already failed or rate-limited, skip the separate `rewriteProductTitle` AI call and use `cleanAmazonTitle(...)` instead.

This reduces burst traffic and prevents a title-only AI failure from worsening the rate-limit spiral.

### 3. Make refill fallback use the same no-drop behavior

The spare-pool refill currently calls `generateProductContentCombined`, so once that helper guarantees a fallback description, refilled products will also no longer be silently dropped.

### 4. Add diagnostic logging

Add clear logs when the deterministic fallback is used, so we can distinguish:

- AI-generated product descriptions
- fallback descriptions used because of 429/empty output
- actual Amazon shortage cases

## Expected result

New listicle posts should render all 10 product cards whenever 10 Amazon products are available. If Amazon genuinely returns fewer than 10 valid real products, the post may still have fewer, but that will be logged as an Amazon candidate shortage rather than an AI-description failure.

## What stays untouched

- Locked listicle template layout and structure
- User prompts and custom prompt text
- Database schema
- Existing WordPress posts already published