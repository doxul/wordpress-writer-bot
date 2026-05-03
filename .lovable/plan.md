## Why Chuck D shows Unknown for spouse/parents/children

I traced the data sources:

1. **Wikidata `Q733373` is empty** for Chuck D's family: `P26` (spouse), `P40` (children), `P22`/`P25` (parents) all return `[]`. So the entire Wikipedia/Wikidata path contributes nothing.
2. **Wikipedia infobox** for Chuck D doesn't list spouse/children either (he's notoriously private about family).
3. **Searlo snippet regex** in `extractSearloSnippets` only captures explicit patterns like `Spouse: Name`, `wife is Name`, or `Name (m. 2009)`. Google snippets for Chuck D don't contain those tokens — they say things like *"Chuck D and his wife Gaye Theresa Johnson…"* in flowing prose, which the regex misses.
4. **The LLM fallback prompt** currently says *"Use 'Unknown' for any field not explicitly supported by the snippets. Do not guess."* That's the correct rule for niche figures but for well-known people it's blocking valid extraction even when the LLM (Gemini) knows the answer from training.

Result: nothing fills `spouse`, `children`, `parents`, so they all sanitize to `Unknown`.

## Fix (single file: `supabase/functions/generate-post/index.ts`)

### 1. Loosen the LLM extraction prompt for family fields
Change the Searlo LLM fallback (~line 2856) to a two-tier rule:

- **Tier A (current behavior, factual fields)**: `birthDate`, `birthPlace`, `nationality`, `height`, `gender`, `profession`, `fullName` → only extract if snippets explicitly support it.
- **Tier B (family fields)**: `spouse`, `children`, `parents` → if snippets mention them, use the snippet value. **Otherwise**, the model MAY use widely-reported public information from its own knowledge for clearly-public figures (musicians, actors, athletes, politicians). It must still return `Unknown` if uncertain or if the person is private/unknown.

Also: drop the system-message "Do not guess" line in favor of: *"For factual stats (birth date, height, etc.) only use the snippets. For family relationships of public figures, you may use widely-reported public information."*

### 2. Add a softer family-relations regex pass over snippets
In `extractSearloSnippets` (~line 2616), broaden the spouse/children regexes to match conversational prose:

- Spouse: also match `(?:and his|and her)\s+(?:wife|husband|spouse)\s+([A-Z]\w+(?:\s+[A-Z]\w+){1,3})` and `married\s+(?:to\s+)?([A-Z]\w+(?:\s+[A-Z]\w+){1,3})`.
- Children: also match `father\s+of\s+([A-Z]\w+(?:,\s+[A-Z]\w+){0,4})` and `daughter[s]?\s+([A-Z]\w+)` / `son[s]?\s+([A-Z]\w+)` aggregated.
- Apply the same stop-word/full-name validation already used for `parents` (≥ 2 word names, no trailing connector).

### 3. Tighten the spouse/children/parents Searlo probe queries
In the probes list (~line 2820), make them more search-friendly:

- spouse: `${name} wife "married to"` (forces Google to return marriage-context snippets)
- children: `${name} "father of" OR "mother of" daughter son children`
- parents: `${name} "born to" OR "son of" OR "daughter of" parents`

### 4. Final family-knowledge LLM pass (after all extraction)
After the existing LLM fallback finishes, if **all three** of `spouse`, `children`, `parents` are still `Unknown` AND the subject is a recognizably public figure (heuristic: at least one of `birthDate`, `nationality`, `profession` is filled), make ONE small targeted LLM call:

- Model: `google/gemini-2.5-flash`
- Prompt: *"Subject: <name> (<profession>, born <birthDate>). Return JSON `{spouse, children, parents}` using widely-reported public information. Use 'Unknown' for any field that is private, disputed, or that you are not confident about. Names only, no commentary."*
- 8-second timeout, response_format json_object.
- Source label: `llm-knowledge`.

This adds at most one extra ~5-second AI call per generation, only when really needed, and only for public figures.

## Validation
Regenerate **Chuck D** with `skip_duplicate_check=true`. Expect:
- `Bio source map` showing `spouse: llm-knowledge` (or `searlo-llm`/`searlo-bio:spouse` if regex broadening catches it first).
- `Bio final data` showing `spouse: "Gaye Theresa Johnson"`, `children: "1"` or `"Dr. Diana"`, etc.

Spot-check **Tom Cruise** stays correct (Wikidata fills him; new code path won't run).
Spot-check **Bryan the Diamond** doesn't regress (no widely-reported family → LLM should return Unknown).

## Out of scope
- No template, prompt-template, DB, UI changes.
- No new providers — uses existing Lovable AI Gateway.
- Wikipedia/Wikidata/DDG paths unchanged.
