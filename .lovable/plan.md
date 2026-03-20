

## Fix Perplexity Artifacts + Use Perplexity Only for Net Worth Box & At a Glance

### Problem
1. Perplexity-generated content includes citation markers like `**[1]**`, `**[2]**`, `[3]` and source links that pollute the output
2. User wants Perplexity used **only** for the net worth heading figure and the "At a Glance" bio data — not for general content generation. The selected AI provider (e.g. Mistral) should handle all other content.

### Changes

**1. Enhance `cleanAIContent()` in `supabase/functions/generate-post/index.ts`**
- Add regex to strip Perplexity citation markers: `[1]`, `**[2]**`, `[3]`, etc.
- Strip inline citation patterns like `[source]`, numbered bracket references
- Remove any trailing URLs or citation blocks Perplexity appends

**2. Modify article template generation logic (same file, ~line 1337–1433)**
- For the **heading figure** (net worth box): Always use Perplexity Sonar when `PERPLEXITY_API_KEY` is available, regardless of the selected AI provider. Fall back to the user's chosen provider if no key.
- For the **bio data** (At a Glance table): Always use Perplexity Sonar when available, with fallback to the user's chosen provider.
- For **all other content** (article body, intro section, FAQs, title, etc.): Always use the user's selected AI provider (Mistral, Claude, DeepSeek, Lovable AI, or Perplexity if they explicitly chose it).

Implementation: Create a helper `generateWithPerplexity(prompt)` that directly calls the Perplexity API, separate from the main `generateWithAI()` which respects the user's chosen provider. The heading and bio calls will use `generateWithPerplexity()` with fallback to `generateWithAI()`.

**3. Clean bio data from Perplexity artifacts**
- Apply the same citation-stripping to the bio JSON response before parsing

### No UI changes needed
The provider dropdown still works as before — it controls the main content generation provider. Perplexity is silently used for the two data-accuracy-critical sections (net worth figure + bio table) behind the scenes.

### Files Modified
- `supabase/functions/generate-post/index.ts`

