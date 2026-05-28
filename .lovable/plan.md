## Scope

Remove **Perplexity as a user-selectable AI provider** from the app — UI, types, store, cost estimator, edge-function generation branches, and the DB `ai_provider` check constraint.

The internally-named helpers `generateWithPerplexity` and `perplexitySearch` in `generate-post/index.ts` are **already Searlo-backed** (the function names were kept to minimize call-site churn). They will be renamed to Searlo-named so no "perplexity" word remains. The bio-cascade logic that currently logs `Perplexity gate / Perplexity skipped` and uses `PERPLEXITY_API_KEY` for structured bio extraction (the only real Perplexity API usage left for bios) will be switched to a Searlo + Mistral path so we no longer call api.perplexity.ai anywhere.

## Frontend changes

1. `src/types/index.ts` — drop `'perplexity'` from `AIProvider`; remove `PerplexityModel` type and `defaultPerplexityModel` from `AISettings`.
2. `src/stores/appStore.ts` — remove `defaultPerplexityModel: 'sonar'`.
3. `src/hooks/useCloudSync.ts` — remove `defaultPerplexityModel` mapping.
4. `src/components/settings/AISettings.tsx` — remove the Perplexity card (lines ~271–290), the `perplexityModels` array, the `<SelectItem value="perplexity">` in the default-provider dropdown, and the `PerplexityModel` import.
5. `src/components/bulk/BulkGenerator.tsx` — remove `perplexityModels`, the `'perplexity'` branches in provider→model resolution (lines 106, 220, 405), and the `<SelectItem value="perplexity">` (line 743).
6. `src/components/generate/GenerateForm.tsx` — remove the two `=== 'perplexity'` ternary branches (lines 115, 151).
7. `src/lib/costEstimator.ts` — remove the Perplexity pricing entry.

## Edge-function changes (`supabase/functions/generate-post/index.ts`)

1. **Delete** the two `currentProvider === "perplexity"` blocks at lines ~2007 and ~2164 (article + section generation paths). The default-provider list comment at line 1645 will drop the word "Perplexity".
2. **Rename** `generateWithPerplexity` → `generateWithSearlo` and `perplexitySearch` → `searloSearch`. Update all call sites. (They're already Searlo-backed; this just makes the names honest.)
3. **Bio extraction** (`Step B: Pass collected evidence to Perplexity for structured extraction` at ~6259): switch from a Perplexity completion to **Mistral structured extraction** using the snippets already collected by Searlo. Same JSON shape, same downstream merge, so no other code changes. Log lines `Perplexity gate` / `Perplexity skipped` / `Perplexity often hallucinates…` → renamed to `Bio search gate` / `Bio search skipped` / `Searlo can return…`.
4. The merge tag `mergeSources[k] = 'perplexity'` (~6327) becomes `'searlo'`.
5. Remove any `Deno.env.get("PERPLEXITY_API_KEY")` reads. The `PERPLEXITY_API_KEY` secret stays in the project (managed by the connector, can't be deleted via tools) but is no longer referenced by code.

## Database change

Add a migration that updates the `posts.ai_provider` check constraint to drop `'perplexity'`:

```
ALTER TABLE public.posts DROP CONSTRAINT IF EXISTS posts_ai_provider_check;
ALTER TABLE public.posts ADD CONSTRAINT posts_ai_provider_check
  CHECK (ai_provider IN ('mistral','claude','deepseek','lovable-ai','openai'));
```

Same for `bulk_generation_jobs.ai_provider` if a check constraint exists there. Existing rows with `ai_provider='perplexity'` (if any) will be migrated to `'mistral'` first to avoid constraint violation.

## Out of scope

- Listicle / Recipe / Article / Info List / Joke / Fashion News templates — untouched.
- Searlo functionality itself — untouched.
- The "Mamoudou Athie" image/spouse/net-worth bugs from the prior plan — separate work; will not be bundled into this change.

## Verification

1. AI Settings page no longer shows the Perplexity card; provider dropdown has no Perplexity row.
2. Generate and Bulk Generator pages don't list Perplexity.
3. Generating a Net Worth post with default settings still works; logs show `Bio search gate` (not `Perplexity gate`) and `mergeSources[*] = 'searlo'`.
4. `rg -i perplexity src/ supabase/functions/` returns nothing (migrations may still mention it historically — that's fine).
5. DB: `INSERT INTO posts (..., ai_provider) VALUES (..., 'perplexity')` fails with check-constraint error.
