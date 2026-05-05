## Fix: stop "self-as-spouse" (Dreka Gates → Spouse: Dreka Gates)

### Root cause
Snippets/articles about a subject's relatives (e.g. Kevin Gates' Wikipedia infobox: `Spouse: Dreka Gates`) match the spouse/children/parents regexes in `extractSearloSnippets` and the body-mining fallback. The extracted name — the subject themselves — is written into `bioData.spouse`. No self-name guard exists anywhere in the cascade.

### Edits (single file: `supabase/functions/generate-post/index.ts`)

1. **Add helpers** after `extractSearloSnippets` declaration area (~L2540):
   - `normalizeNameForSelf(s)` — NFD strip diacritics, lowercase, strip punct, collapse spaces.
   - `isSelfName(value, subject)` — true if equal, contained (len ≥ 4), or ≥80% token overlap with ≥2 shared tokens.
   - `filterSelfFromList(value, subject)` — split on `,` / `and`, drop self-name tokens, rejoin.

2. **`extractSearloSnippets`** (L2639) — accept `subject: string` parameter (default `''`):
   - Spouse block (L2655–2661): `if (isSelfName(sv, subject)) { log + skip }`.
   - Children block (L2669–2677): if pure int leave as-is; else apply `filterSelfFromList`; drop field if empty.
   - Parents block (L2684–2700): apply `filterSelfFromList`; drop if empty after filter.
   - Update all 5 call-sites (L2807, L2883, L2907, L3593) to pass `name` / `bioSearchName`.

3. **Wikidata merge** (L2270–2297) — after resolving `refs.spouse / .parents / .children` names, run `filterSelfFromList(joined, name)` before assigning.

4. **Searlo Step-5 scrub** (L2960–2980) — extend the existing `cleared`-block:
   - If `isSelfName(merged.spouse, name)` → clear.
   - `merged.children = filterSelfFromList(merged.children, name)` (then re-validate); clear if empty.
   - Same for `merged.parents`.

5. **Mistral prompts** — add one rule line to both:
   - L2918 system prompt
   - L3618 system prompt
   > `Rule: "spouse", "children", and "parents" must NEVER equal or contain the subject's own name. If the only candidate is the subject themselves, return "Unknown".`

6. **Body-mining pass** (L3593–3634):
   - After regex mine, apply self-filter to spouse/children/parents before assigning.
   - After Mistral parse (L3628), same filter.

7. **Final safety net** in sanitize block (~L3401–3403) — for spouse/children/parents:
   ```ts
   const cleaned = filterSelfFromList(bioData.X || '', bioSearchName);
   if (!cleaned || isSelfName(cleaned, bioSearchName)) {
     console.log(`Bio: rejected self-as-X value="${bioData.X}" subject="${bioSearchName}"`);
     bioData.X = 'Unknown';
   } else bioData.X = cleaned;
   ```

8. **Logging** — every reject logs `Bio: rejected self-as-<field> value="..." subject="..."`.

### Out of scope
Templates, prompts beyond the two added rule lines, DB schema, UI, other edge functions, Searlo cascade order.

### Validation
Regenerate Dreka Gates with `skip_duplicate_check=true`. Expect logs containing `Bio: rejected self-as-spouse value="Dreka Gates"` and Spouse row showing `Kevin Gates` or `Unknown`. Spot-check Kevin Gates / Tom Cruise / Piper Rockelle for no regression.
