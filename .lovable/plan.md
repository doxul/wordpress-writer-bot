## Switch bio enrichment LLM from Gemini to Mistral Large 3 (v25.12)

The biographical enrichment in `supabase/functions/generate-post/index.ts` currently makes 2 calls to Lovable AI (`google/gemini-2.5-flash`):

1. **Searlo LLM fallback** (~L2858-2900) — fills missing bio fields from search snippets
2. **Refinement pass** (~L2904-2985) — upgrades partial values (full names, birthplace, family)

Both will be switched to **Mistral Large 3 v25.12** (`mistral-large-2512`) via the official Mistral API. `MISTRAL_API_KEY` is already configured as a project secret.

### Changes (single file: `supabase/functions/generate-post/index.ts`)

1. Read `MISTRAL_API_KEY` from `Deno.env` near the existing `LOVABLE_API_KEY` lookup.
2. Replace the two `fetch('https://ai.gateway.lovable.dev/v1/chat/completions', …)` calls with calls to `https://api.mistral.ai/v1/chat/completions`:
   - `Authorization: Bearer ${MISTRAL_API_KEY}`
   - `model: 'mistral-large-2512'`
   - Keep the same `messages` and `response_format: { type: 'json_object' }` (Mistral supports JSON mode).
3. Keep the existing 12s `AbortController` timeout and `try/catch` so a Mistral failure falls through cleanly.
4. Update the gating check from `if (… && LOVABLE_API_KEY)` to `if (… && MISTRAL_API_KEY)` for both blocks.
5. Update the `sources[k]` tag from `'searlo-llm-refine'` / `'searlo-llm'` to `'searlo-mistral-refine'` / `'searlo-mistral'` so the bio source map reflects the provider.
6. Leave **all other** Lovable AI / Gemini usage in the project untouched (image generation, content writing, etc. — only the bio enrichment is switched).

### Bundled with the previously-discussed Chuck D fix
While editing this file, also apply the validation/refinement fixes I planned earlier (reject prose-like parents captures, add `height` to refinement keys, allow refinement to replace clearly-invalid values, slightly looser prompt). All of those run inside the same two LLM calls, so they get the Mistral switch automatically.

### Validation
Regenerate **Chuck D** with `skip_duplicate_check=true`. Expect:
- Edge function logs show `Bio refinement: mistral-large-2512` (not gemini)
- Bio sources map shows `searlo-mistral-refine`
- `parents`, `spouse`, `children`, `height` populated or cleanly `Unknown` (no prose garbage)

Spot-check **Ron Paul** to confirm no regression.

### Out of scope
- No template, prompt-template, DB, or UI changes.
- Other LLM features in the project (Mistral/Claude/DeepSeek/Perplexity content generation) keep their existing routing.
- One LLM call per generation; cost shifts from Lovable AI balance to your existing Mistral account.
