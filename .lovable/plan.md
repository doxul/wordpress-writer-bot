## Problem (verified on Ron Paul post)

Current output looks like:
- fullName: `Ron Paul` (should be `Ronald Ernest Paul`)
- birthPlace: `Pittsburgh` (should be `Pittsburgh, Pennsylvania`)
- spouse: `to Carol` (should be `Carol Wells`)
- children: `Unknown` or partial (should be `5 (Ronald, Lori, Rand, Robert, Joy)`)
- parents: `Unknown` (should be `Howard Caspar Paul, Margaret Dumont`)

Root causes in `supabase/functions/generate-post/index.ts`:

1. **Spouse regex bleed-through**: `extractSearloSnippets` (~L2618-2624) matches `married to carol` and stores `to carol` because the `married\s+(?:to\s+)?` capture group is the next word — when the snippet is `Paul married to Carol Wells`, regex captures `to Carol` (lowercase `to` survives because `[A-Za-z]` allows it after first char). Plus once `out.spouse = "to Carol"` is set, downstream layers don't overwrite.
2. **No refinement step**: The Searlo regex sets `spouse=Carol`, then the LLM passes early-exit because the field is "filled". Same for `fullName=Ron Paul` (matches `Full name: Ron Paul` infobox) — never gets upgraded to legal name.
3. **birthPlace** comes from KP/infobox as a single token (`Pittsburgh`) and is never enriched with the state.
4. **Children/parents** from snippets often capture only one name (e.g., `father of Rand`) and the LLM-knowledge pass currently only runs when **all three** family fields are empty (L2902) — so partial bad values block it.

## Fix (single file: `supabase/functions/generate-post/index.ts`)

### 1. Clean the spouse regex capture
- Change spouse `married` regex to require a capital first word (drop the optional `to` lookahead leaking through):
  `/\bmarried\s+(?:to\s+)?([A-Z][A-Za-z'’\-.]+(?:\s+[A-Z][A-Za-z'’\-.]+){1,3})/`
- Add a post-clean strip: trim leading `to `, `the `, `a `, `an ` from any captured spouse value before assigning.
- Apply same trimming inside the `extractInfobox` and KP paths for safety.

### 2. Always-on LLM REFINEMENT pass (replaces the "fill only if missing" gate)

After the existing extraction cascade, if the subject looks like a public figure (`merged.birthDate || merged.nationality || merged.profession`), run ONE Gemini-2.5-flash call that **refines** existing values, not just fills missing ones. Pass the current merged values plus the accumulated Searlo snippets and ask the model to:

- `fullName`: return the full legal name (first + middle + last). If current value is only first+last and the model knows the middle name (widely-reported), upgrade it. Otherwise keep current.
- `birthPlace`: return `City, State/Region, Country` format. If current is just the city and the state/country is widely known, append it. Otherwise keep current.
- `spouse`: return full name(s) of spouse(s). If current is only a first name (`Carol`) and the public figure has a known full spouse name (`Carol Wells`), upgrade.
- `children`: return `<count> (Name1, Name2, …)` when names are publicly known, else just `<count>`, else `Unknown`.
- `parents`: return `Father Full Name, Mother Full Name` when widely reported.

Replace existing values only when the new value is clearly more complete (longer, contains the old value as a substring OR adds a comma/region/middle-token). Keep current if model returns "Unknown".

### 3. Remove the redundant "all-three-missing" family pass
The new always-on refinement pass supersedes the L2900-2949 `familyMissing` block — delete it to avoid double LLM calls.

### 4. Tighten the children regex to keep counts
Currently `/\bhas\s+(\d+)\s+(?:children|kids|...)/` captures `5` alone. Keep that, but mark it as a "partial" so the refinement pass knows to enrich it with names.

### Validation
Regenerate **Ron Paul** with `skip_duplicate_check=true`. Expect:
- `fullName: Ronald Ernest Paul`
- `birthPlace: Pittsburgh, Pennsylvania` (or `…, United States`)
- `spouse: Carol Wells`
- `children: 5 (Ronald, Lori, Rand, Robert, Joy)`
- `parents: Howard Caspar Paul, Margaret Dumont`
- Bio source map should show `searlo-llm-refine` for the upgraded fields.

Spot-check a private figure (e.g. **Bryan the Diamond**) to confirm refinement keeps `Unknown` when there's no widely-reported info — i.e. doesn't hallucinate.

## Out of scope
- No template, prompt-template, DB, UI, or other-provider changes.
- Wikipedia/Wikidata/DDG paths unchanged.
- One additional ~5s LLM call per generation when subject is a public figure.
