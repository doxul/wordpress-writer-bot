## What I found

- The database confirms `best face wash for seborrheic dermatitis` was published with **7 Amazon product links**.
- Recent function logs do not retain/match that exact generation run, so the post content is the reliable signal here.
- The current Amazon query flow still relies on AI to refine the title. For this title it can turn:
  - `best face wash for seborrheic dermatitis`
  - into something like `face wash seborrheic dermatitis`
- That is close, but it does **not preserve the true buyer keyword** you want: `face wash for seborrheic dermatitis`.
- The search category picker also does not explicitly recognize `face wash`, `cleanser`, `dermatitis`, etc., so these topics can fall back to broader `All` instead of a better Beauty/Health category.

## Plan

1. **Add deterministic Amazon keyword cleanup**
   - Create a small helper in `supabase/functions/generate-post/index.ts` that removes only ranking/editorial words from the beginning of a topic/title.
   - Examples:
     - `best face wash for seborrheic dermatitis` → `face wash for seborrheic dermatitis`
     - `top 10 hair mousse for volume` → `hair mousse for volume`
     - `best dual voltage hair dryer` → `dual voltage hair dryer`
   - This keeps important words like `for`, because they can be part of the actual Amazon search phrase.

2. **Prioritize the cleaned exact keyword over AI-refined queries**
   - Build `queryVariants` with the deterministic cleaned keyword first.
   - Keep the AI-refined query as a secondary fallback/variant, not the primary search.
   - The last-ditch refill should also use the cleaned exact keyword, not the AI-shortened query.

3. **Improve category detection for beauty/skin topics**
   - Extend `pickSearchIndex` so terms like `face wash`, `cleanser`, `dermatitis`, `acne`, `eczema`, `shampoo`, `conditioner`, `hair mousse`, and similar personal-care terms route to a better Amazon search index.
   - This should help the Amazon API return product-heavy results instead of noisy broad results.

4. **Make fallback logging accurate**
   - Fix the short-listicle warning so it reports the real `validCandidates.length`, not the already-sliced `finalProducts.length`.
   - Add the exact primary Amazon query to the warning log so future short posts show whether the keyword cleanup worked.

5. **Validation after implementation**
   - Test the cleanup behavior against the exact examples above.
   - Deploy/test the updated edge function path and verify logs show Amazon searching `face wash for seborrheic dermatitis` as the primary query.

## Expected result

Future generated/republished posts for this topic should search Amazon with the true product keyword and have a much better chance of filling all **10** product slots.