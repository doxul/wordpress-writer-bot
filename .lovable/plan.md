## Goal

DeepSeek caching is already on for every call (`withDeepSeekCachePreamble` wraps every DeepSeek request with a shared ~1.5K-token system preamble). The problem: it only caches the global preamble. Once the template-specific instructions start, every byte after that is a cache **miss** because each topic differs.

We extend the cacheable prefix with a **template-specific stable block** (joke, listicle, recipe, article, infolist, fashion_news) that gets prepended right after the global preamble whenever the bulk job is running that template. This way, within a single bulk job (always one template), every DeepSeek call shares an identical prefix of **global preamble + template preamble**, so hit rate jumps from ~1.5K tokens to ~3–5K tokens per call.

No template prompt, layout, structure, or output is changed. The blocks only restate rules the locked templates already enforce.

## Scope

One file: `supabase/functions/generate-post/index.ts`.

No DB migration, no UI change, no template change, no other edge function touched.

## Implementation

### 1. Add a module-level "current template type" variable

Next to the existing `currentProvider` / `currentModel` module-level vars, add:

```ts
let currentTemplateType: string = '';
```

Set it once at the top of the request handler the same place `currentProvider`/`currentModel` are set, reading `template.type` from the incoming payload (it's already on the template object — values: `listicle | article | recipe | infolist | joke | fashion_news | howto | review | comparison`). Defaults to empty string.

### 2. Add per-template cacheable blocks

Right after the existing `DEEPSEEK_CACHE_PREAMBLE` constant (~line 1595), add a map of stable, long (target 1500–2500 chars each ≈ 400–700 tokens), purely **restate-existing-rules** blocks:

```ts
const DEEPSEEK_TEMPLATE_PREAMBLES: Record<string, string> = {
  joke: `TEMPLATE CONTEXT: JOKE LIST GENERATION ... <restates joke rules already in the joke prompt: dadjoke style, setup/punchline shape, JSON {"jokes":[...]} when asked, 50 per round, no numbering, no emojis in setup, etc.>`,
  listicle: `TEMPLATE CONTEXT: PRODUCT LISTICLE / GIFT GUIDE ... <restates: 10 items, brand-first naming, no fabricated specs, no prices, intro then product blocks then conclusion, etc.>`,
  recipe: `TEMPLATE CONTEXT: RECIPE POST ... <restates: title, intro, ingredients list, step-by-step method, tips, no invented nutrition facts, US units default, etc.>`,
  article: `TEMPLATE CONTEXT: LONG-FORM ARTICLE / NET WORTH ... <restates: H2 sections, factual discipline, no fabricated numbers, neutral tone, etc.>`,
  infolist: `TEMPLATE CONTEXT: INFO LIST ... <restates structure rules>`,
  fashion_news: `TEMPLATE CONTEXT: FASHION NEWS REWRITE ... <restates: editorial tone, no plagiarism of source, attribution at end handled downstream, etc.>`,
};
```

Each block ends with the same closing sentence ("Acknowledge silently. Now follow the user message exactly.") so the byte tail is also stable.

### 3. Update `withDeepSeekCachePreamble` to inject the template block

```ts
function withDeepSeekCachePreamble(messages: any[]): any[] {
  const blocks: any[] = [{ role: 'system', content: DEEPSEEK_CACHE_PREAMBLE }];
  const tmpl = DEEPSEEK_TEMPLATE_PREAMBLES[currentTemplateType];
  if (tmpl) blocks.push({ role: 'system', content: tmpl });
  return [...blocks, ...messages];
}
```

Order matters: global preamble is always first (so its bytes cache across all templates and all jobs ever), template block second (caches across every call in the bulk job), then the variable per-topic content.

### 4. Improve cache logging so we can verify

Update `logDeepSeekCache` to also print the template type and the cache hit %:

```ts
console.log(`DeepSeek cache [${label}] tmpl=${currentTemplateType || 'none'}: hit=${hit} miss=${miss} (${pct}%) model=${model}`);
```

### 5. Wire `currentTemplateType` from `bulk-generate`

`bulk-generate` already calls `generate-post` per topic with the template payload — no change needed in `bulk-generate` itself; `generate-post` just needs to read `body.template?.type` (already there) into `currentTemplateType` at the top of the handler. Same place `currentProvider = body.aiProvider` is set today.

## Expected effect

For a 12K-topic DeepSeek joke bulk job:
- **Before:** ~1500 cached tokens / call (global preamble only). Rest is miss.
- **After:** ~3000–4000 cached tokens / call from the 2nd call onward (global + joke block). Per-topic user prompt remains a miss (unavoidable — it's the variable input).
- **Cost impact:** DeepSeek cache hits bill at ~1/10 the input rate, so input cost drops proportionally to the cached fraction.

## Verification

1. Run a small DeepSeek bulk job (5 topics) on the joke template.
2. Pull `generate-post` edge logs and grep for `DeepSeek cache`.
3. Confirm: first call low hit%, calls 2–5 show ~3K+ hit tokens with `tmpl=joke`.
4. Repeat on listicle template — verify `tmpl=listicle` and same hit pattern.
5. Run a Mistral bulk job — confirm no behavior change (preamble only applies in the DeepSeek branch).

## Out of scope

- Template prompts, layouts, structures (LOCKED).
- Mistral / Claude / OpenAI / Lovable AI / Perplexity branches (no cache-prefix change).
- UI toggle for cache (cache is automatic; no toggle needed).
- `bulk-generate/index.ts` logic.
