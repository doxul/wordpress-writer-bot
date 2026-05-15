## Problem

In the live listicle (`/best-amazon-jewelry-for-indie-outfits/`) some product blurbs read "A great product for your needs." That string is a hard-coded fallback in `supabase/functions/generate-post/index.ts` inside `generateProductContentCombined` (lines 458 and 464). It is used when:

1. The combined Mistral/AI call throws (timeout, 429, 5xx), or
2. The response parses but the description half (`parts[0]` before `|||SEPARATOR|||`) is empty after cleanup — common when the model returns only a title, drops the separator, or returns malformed output.

When this happens we currently still publish the product with the placeholder, which is what shows up on WordPress.

## Goal

Never publish a generic fallback blurb. If we cannot get a real description, retry; if it still fails, generate a description-only call; if that fails, skip that product instead of writing junk to WP.

## Plan

1. **Harden parsing** in `generateProductContentCombined`
   - If `parts.length < 2` (model didn't include the separator), treat the whole output as the description and re-generate the title via existing `rewriteProductTitle`.
   - Trim more aggressively but don't accept descriptions shorter than ~40 chars as valid.

2. **Add a description-only retry path**
   - New helper `generateProductDescriptionOnly(amazonTitle, topic, productPrompt)` that calls the AI with just the description prompt (no separator gymnastics). Use this as the second attempt when the combined call yields an empty/too-short description.

3. **Remove the generic string fallback**
   - Replace both occurrences of `'A great product for your needs.'` with a thrown error / sentinel return (`description: null`).
   - In the listicle assembly loop (caller of `generateProductContentCombined`), if description is still null after the retry, **skip the product** (don't render it, don't count it toward the listicle count) and log a warning.
   - If skipping would drop the list below the requested count, the loop should pull the next Amazon candidate (existing pattern already does this for missing images — mirror it).

4. **Backfill / cleanup (optional, ask user)**
   - Offer a one-shot script that finds existing posts whose `content` contains the placeholder and either (a) re-runs description generation for those product blocks, or (b) flags them for manual review. Only build this if user wants it.

## Files touched

- `supabase/functions/generate-post/index.ts` — items 1–3 above (listicle template only; do not touch other templates per project lock).

## Out of scope

- No template layout/prompt changes (templates are locked).
- No DB schema changes.
- Other templates (Recipe, Joke, Net Worth, Info List, Fashion News) are untouched.
