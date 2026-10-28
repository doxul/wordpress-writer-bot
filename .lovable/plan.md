# Always give recipe posts a featured photo

## Why this post had none
"Cinnabon copycat cinnamon roll recipe" (WordPress post 24220) went through the same strict photo checker used for celebrity pages. It searched for the exact title and only accepted a photo of that exact dish. Every photo it found was turned down, so the post was published with no photo. No reason was saved for this post.

## What changes (recipe posts only; people/net worth pages stay strict)
1. **Looser photo check for recipes.** The checker accepts any clear photo of the same kind of food (any cinnamon roll, any chili dip). It still rejects photos that aren't food, collages, screenshots, AI-made images and images covered in text.
2. **Simpler searches when the first one finds nothing.** Search terms step down gradually:
   - full dish name ("cinnabon copycat cinnamon roll")
   - without brand/filler words like copycat, easy, best, homemade, recipe, or brand names ("cinnamon roll")
   - the main food word only ("cinnamon rolls", then "pastry")
   Google → Bing → DuckDuckGo, same as now.
3. **Last-chance step.** If the checker still turns everything down, use the best photo from the simpler searches that loads properly and is big enough, whatever the checker said. Recipe posts no longer go out with no photo.
4. Photos keep being linked from the source the same way as now. No AI images and no uploads.
5. Each post records which step picked its photo, so missing or weak photos can be traced.

## Optional repair of existing posts
Once this is live, I find published recipe posts with no featured photo (starting with post 24220) and add one with the new rules. Only the photo is added. The article text stays the same. I'll tell you how many there are before changing anything.

## Technical details
- `supabase/functions/generate-post/index.ts` `searchFeaturedImage`: add a recipe mode (set by the template). It uses a relaxed vision prompt ("same food category"), a query ladder from a new tested helper `recipeImageQueries(topic)`, and a final probe-only fallback. Save `image_diag` for recipes.
- The DeepInfra batch/hybrid path reuses the same function through assembly, so bulk runs get this too.
- Add unit tests for `recipeImageQueries` (e.g. "cinnabon copycat cinnamon roll recipe" → includes "cinnamon roll").
- The recipe layout/template itself stays unchanged; only the photo selection changes.
