## Track A + Track B (Searlo.tech) — implementation plan

Single file: `supabase/functions/generate-post/index.ts`. No template / prompt / DB / UI / bulk-generate / Listicle / Recipe / Info List changes.

### Track A — free, no new keys (ships unconditionally)

1. **Wikidata `P21` gender** in `fetchWikipedia` → map `Q6581097→Male`, `Q6581072→Female`, fall back to entity-label lookup for other IDs.
2. **New `fetchWikipediaInfobox(name)`** → `https://en.wikipedia.org/w/api.php?action=parse&page=<name>&prop=text&section=0&format=json`. Parse `<table class="infobox">` rows by `<th>` label: `Height`, `Spouse(s)`, `Children`, `Parent(s)`, `Father`, `Mother`. Strip `<sup>` footnote refs, keep `(m. 1957)` markers, collapse whitespace.
3. **Wire into `runBioCascade`** as source `wiki-infobox`, before any Searlo call. Existing `if (!merged[k])` dedup means it only fills empty slots.
4. Extend the `Bio source map:` log with `wiki-infobox` and `searlo` labels.

Outcome with Track A alone: Ron Paul fully fixed (Wikipedia infobox has all rows). Chuck D gets gender from Wikidata; family/height rows still depend on Track B.

### Track B — Searlo.tech, gated by `SEARLO_API_KEY`

1. **New helper `fetchSearloWeb(query)`** — single POST/GET (per Searlo's `/search` endpoint) with `Authorization: Bearer <key>` + `q`, `gl=us`, `hl=en`. 8s timeout. Any non-200 / network error → log + return `null`. Never blocks generation.

2. **`extractSearloKnowledge(json)`** — opportunistic deterministic reader. Searlo's documented schema confirms organic results; KP / entity-card / infobox / answer-box / PAA fields are advertised but the exact JSON keys are not in public docs. Implementation walks the response object and matches any of these top-level or nested keys (case-insensitive): `knowledge_graph`, `knowledgeGraph`, `entity`, `entity_card`, `infobox`, `answer_box`, `answerBox`. From whichever block is present, map by label (case-insensitive):
   - `Spouse | Spouse(s) | Partner` → `spouse`
   - `Children` → `children`
   - `Parents | Father | Mother` → `parents` (concatenate Father+Mother if both)
   - `Height` → `height`
   - `Born | Date of birth` → `dob` + `birthplace` via existing prose parsers
   - `Nationality` → `nationality`
   - `Gender` → `gender`
   - `Occupation | Occupations` → `occupation`
   - Strip `[1]`, `(more)`, trailing source refs. Never overwrite an already-filled field.

3. **`extractSearloSnippets(json)`** — fallback when no KP/entity/infobox block is present. Concatenate `organic[].snippet` (cap 10) and run the existing prose-extraction regexes for spouse/children/parents/height. Same dedup rules.

4. **`extractSearloSocials(json)`** — walk every URL in the response (`organic[].link`, any `website` field, snippet-embedded URLs) → bucket-map by domain through existing `normalizeSocialUrl` + reserved-handle filter (instagram / x.com / facebook / youtube / tiktok).

5. **Three gated call sites in `runBioCascade`**, each at the *end* of its respective cascade and each capped at 1 Searlo call:
   - **Facts**: `q = "<name>"` → `extractSearloKnowledge` → `extractSearloSnippets` if KP block missing.
   - **Socials**: `q = "<name> instagram twitter facebook youtube tiktok"` → `extractSearloSocials`.
   - **Skipped entirely** if all relevant slots are already filled by Wikipedia/Wikidata (short-circuit before HTTP).

6. **Hard guardrails**:
   - Whole integration wrapped in `if (Deno.env.get('SEARLO_API_KEY'))`. Without the secret → zero behavior change, Track A still ships.
   - **Cap 3 Searlo calls per generation** total. Typical case 1–2.
   - `searlo-kp`, `searlo-snippets`, `searlo-socials` added to the `Bio source map:` log so per-post contribution is visible.

### Secret needed for Track B

`SEARLO_API_KEY`. After you confirm this plan, I'll request it via the secret tool — you'll paste it once and it'll be stored securely for the edge function.

### Out of scope

- No re-publish of `/chuck-d-net-worth-2/` or `/ron-paul-net-worth-2/` (you'd regenerate manually to validate).
- No template / prompt / UI / Perplexity-quota changes.
- No Serper, Firecrawl, or rendered-browser provider.

### Validation

- **Without `SEARLO_API_KEY`**: regenerate Ron Paul → all four fields populate from Wikipedia infobox + Wikidata. Chuck D → gender + socials fill, family rows stay Unknown. No `searlo` log lines.
- **With `SEARLO_API_KEY`**: regenerate Chuck D → expect `spouse`, `parents`, `height`, `gender`, socials populated (KP if Searlo returns it, snippet regex otherwise). `Bio source map:` shows which Searlo path contributed. Regenerate Ron Paul → unchanged (Wikipedia covered it; Searlo short-circuits, 0 calls billed).
- Topic with no Wikipedia article and no Searlo KP → graceful Unknowns, no crash, ≤3 Searlo calls.

### Decision

Confirm one:
- **Ship A + B (Searlo) as described** — I'll implement, then prompt for `SEARLO_API_KEY`.
- **A + B but socials-only** — skip the facts cascade, use Searlo only for social handles (saves ~2 calls/post).
- **A only** — skip Searlo entirely.
