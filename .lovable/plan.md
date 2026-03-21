
Fix the “At a Glance” lookup by changing it from a single prompt-based Perplexity call into a real live-search extraction pipeline.

1. Replace the current bio lookup in `supabase/functions/generate-post/index.ts`
- Keep Perplexity for the net worth box and bio table only.
- Stop relying on one `chat/completions` prompt to both search and infer the answer.
- Build a dedicated helper for live search that runs several targeted queries for the cleaned person name, for example:
  - `James Zenni date of birth`
  - `James Zenni born`
  - `James Zenni birthplace`
  - `James Zenni nationality`
  - `James Zenni biography`
- Use Perplexity’s live search results as the source of truth, not training knowledge.

2. Add a two-step extraction flow
- Step A: fetch live search results/snippets for those queries.
- Step B: pass the returned snippets/URLs into a second Perplexity call that only extracts structured fields from that evidence.
- Require strict JSON output for:
  - `fullName`
  - `birthDate`
  - `birthPlace`
  - `nationality`
  - `height`
  - `profession`
  - `gender`
- This avoids the model skipping facts that are visible in search results but not “confident” enough in a generic prompt.

3. Add deterministic fallbacks for missing fields
- If Perplexity still returns `Unknown`, run simple server-side pattern matching on the live snippets:
  - detect birth years like `born 1955` or standalone `1955`
  - detect birthplace/location phrases
  - prefer partial truthful values over `Unknown`
- This is especially important for cases like James Zenni where Google exposes a year but not always a full profile page.

4. Improve observability in logs
- Log:
  - cleaned search name
  - the exact search queries used
  - top returned snippets/URLs
  - final extracted JSON
  - which fields came from fallback parsing
- That will make future debugging much easier when a field still comes back as `Unknown`.

5. Keep the rest of generation unchanged
- Main article body still uses the user-selected provider.
- Only the net worth figure and “At a Glance” stay on Perplexity.
- No database or UI changes needed.

Technical details

```text
Current flow
topic -> one Perplexity prompt -> JSON -> Unknown

Proposed flow
topic
  -> clean person name
  -> Perplexity live search (multiple focused queries)
  -> collect snippets + URLs
  -> structured extraction from evidence
  -> regex fallback for year/place
  -> final bio JSON
```

Why the current version still fails
- The logs show Perplexity is being called with `sonar-pro`, but the app still trusts a single model-generated JSON response.
- That means if the model does not confidently synthesize `birthDate` or `birthPlace`, those values become `Unknown` even when Google snippets contain them.
- The fix is to search first, then extract from actual live evidence, with a deterministic fallback.

Files to update
- `supabase/functions/generate-post/index.ts`

Expected result
- James Zenni should be much more likely to resolve to a birth year like `1955` if that appears in live search snippets.
- Birthplace and nationality will also improve because the code will use live evidence instead of only a generic research prompt.

Important note
- This changes content-generation logic, so I would implement it carefully without altering your broader article prompts beyond the bio lookup path only.
