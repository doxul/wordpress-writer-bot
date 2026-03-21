

## Improve Perplexity Bio Data Search for "At a Glance"

### Problem
The bio prompt (line 1450) says "based on your training knowledge" which undermines Perplexity's web search capability. The `generateWithPerplexity()` helper (line 1344) doesn't use any search-enhancing parameters. For someone like James Zenni, Google shows he was born in 1955, but Perplexity isn't being told to actively search the web for this data.

### Changes — `supabase/functions/generate-post/index.ts`

**1. Update `generateWithPerplexity()` to accept optional search config** (lines 1344-1368)
- Add optional `searchDomainFilter` and `searchRecencyFilter` parameters
- Pass `search_domain_filter` to Perplexity API when provided
- Use `sonar-pro` model for bio data (multi-step reasoning, 2x more citations — better at finding obscure data)

**2. Rewrite the bio prompt** (lines 1450-1464)
- Remove "based on your training knowledge" — replace with explicit search instructions
- New prompt: "Search the internet thoroughly for biographical information about [topic]. Check Wikipedia, Google Knowledge Panel results, Bloomberg, Forbes, IMDb, LinkedIn, news articles, and any available biographical databases. For example, search for '[person name] date of birth', '[person name] birthplace', '[person name] nationality' etc."
- Keep the JSON schema the same
- Keep "Unknown" as fallback

**3. Pass search config for bio call** (line 1466)
- Call `generateWithPerplexity(bioPrompt, { searchDomainFilter: ['wikipedia.org', 'bloomberg.com', 'forbes.com', 'imdb.com', 'linkedin.com'] })`
- This tells Perplexity to prioritize these reliable biographical sources

**4. Redeploy** the edge function

### Result
For James Zenni: Perplexity will now actively search Google/web for "James Zenni date of birth" and find the 1955 result. For well-documented celebrities, data accuracy improves significantly. "Unknown" still appears only when data genuinely doesn't exist online.

### Files Modified
- `supabase/functions/generate-post/index.ts`

