## Goal

Two general fixes in `supabase/functions/generate-post/index.ts` (no subject-specific code, applies to every post):

1. **Parents** — always render both Father and Mother when publicly available, with labeled format `Father Name (Father) & Mother Name (Mother)`.
2. **Spouse / Husband / Wife row** — when the subject has no formal marriages, render long-term partners / exes in a clean labeled list with date ranges and an explicit "Never Married" tag; when they do have marriages, also use the labeled date format consistently.

Locked rules (templates, image pipeline, AI providers, hot-link proxy, Searlo-only web search) remain untouched.

## Part 1 — Parents resolver (general)

### New pipeline (mirror of spouse/children)

For every subject, run in order; stop when both/either parent is found with high confidence:

1. **Wikidata P22 (father) + P25 (mother)** — authoritative.
   - Already fetched at line ~6392 but flattened into a single string with `join()`. Replace with separate `fatherId` / `motherId` resolution.
   - Batch-fetch labels in the existing `wbgetentities` call.
2. **Wikipedia infobox `father =` / `mother =`** — already partially parsed at lines 6698–6701. Promote these into the parent resolver and prefer them over snippet text.
3. **Web-snippet extractor** — the existing father/mother regex at lines 7146–7160 produces a `"father, mother"` string. Split it into structured `{father, mother}` before formatting. Keep the subject-proximity guard and `looksPersonish` validation already there.
4. **Confidence gate** — accept Wikidata or Wikipedia infobox directly; require ≥2 agreeing snippets for the snippet path. Otherwise `Not publicly disclosed`.

### Output formatter

`formatParentsDisplay({ father?: string; mother?: string }): string`

- Both → `William Mebarak Chadid (Father) & Nidia Ripoll Torrado (Mother)`
- Father only → `William Mebarak Chadid (Father)`
- Mother only → `Nidia Ripoll Torrado (Mother)`
- Neither → `Not publicly disclosed`

Also add `coerceParentsStringToDisplay(raw)` to upgrade legacy comma-joined strings (e.g. `"William Mebarak Chadid, Nidia Ripoll Torrado"`) at render time so historical data and AI-extractor output never bypass the format. When only one name is present in a raw string and gender can't be inferred, render as `Name (Parent)`.

### Why this fixes Shakira

For `Q22686` (Shakira) Wikidata has both P22 (Q12516860, William Mebarak Chadid) and P25 (Nidia Ripoll Torrado). The current code calls `join(refs.parents)` which can drop the second label silently when one Q-id has no English label cached, and then collapses the structured pair into a comma string before render. Storing father/mother separately and pulling labels per-id eliminates the silent drop and guarantees the labeled output for every subject.

### Code changes

`supabase/functions/generate-post/index.ts`:

- Replace the `refs.parents` flat array (line 6392) with `refs.father = [P22Id]`, `refs.mother = [P25Id]`. Add to the same batch label fetch.
- Replace the block at lines 6485–6491 with: resolve father/mother labels separately → `formatParentsDisplay({father, mother})` → store as `out.parents`.
- Update Wikipedia infobox path (lines 6698–6701) to populate `out.parentsList = {father, mother}` instead of just `out.parents`; format via `formatParentsDisplay`.
- Update snippet path (lines 7146–7197) to set `out.parentsList` when the dual-capture `father ... mother` regex matches.
- At glance render (line 9602 area), replace `titleCaseGlance(bioData.parents || 'Unknown')` with `coerceParentsStringToDisplay(bioData.parents)` so any path produces the labeled format.

## Part 2 — Spouse / partner formatter (general)

### Problem

For subjects with no formal marriages (Shakira has no P26), the code currently produces:
`Lucien Laviscount, Gerard Piqué, Antonio de la Rúa, Osvaldo Ríos (Long Term Relation, Never Married)` — one parenthetical at the end, no per-name date ranges, easy to misread as a single relationship.

### New formatter

`formatPartnersDisplay(partners: { name: string; start?: string; end?: string }[]): string`

For each partner, render `Name (YYYY–YYYY)` / `Name (YYYY–Present)` / `Name` based on P580/P582 qualifiers (already fetched). Join with commas and `" & "` for the last item, then append `" (Never Married)"`.

Examples:
- 4 partners → `Lucien Laviscount (2024–Present), Gerard Piqué (2011–2022), Antonio de la Rúa (2000–2010) & Osvaldo Ríos (1990s) (Never Married)`
- 1 partner only → `A$AP Rocky (2020–Present) (Never Married)`
- Subject only dating, no public dates → `Name (Never Married)`

For subjects WITH marriages (P26), continue using the existing `Name (m. YYYY–YYYY)` format but route through a unified `formatSpouseDisplay(marriages, partners)` so marriages and partners can both appear when relevant. When only marriages exist, render `Tom Holland (m. 2024–Present)` etc., already correct today.

### Code changes

- Extend the P451 fetch at lines 6381–6384 to also pull `P580` (start) and `P582` (end) qualifiers, mirroring the marriage shape at lines 6364–6376.
- Replace the inline string at line 6481 with `formatPartnersDisplay(...)`.
- Update `formatSpouseDisplay` at lines 9571–9576 to:
  - Detect the legacy `"(Long Term Relation, Never Married)"` suffix and re-parse the names into structured partners so historical posts render correctly.
  - Detect the new `(Never Married)` suffix and preserve it untouched.
- Update the AI extractor prompt instructions at line ~8029 to specify that when a subject has only dating relationships, the model must return `partners: [{name, start, end}]` instead of stuffing the spouse field with comma-separated names. Spouse remains marriages only.
- Add a regenerate path that, when both spouse and partners are absent, renders `Not publicly disclosed`.

## Out of scope

- Children pipeline (already generalized).
- Featured image cascade.
- Template layouts / prompts / locked rules.
- DB schema, RLS, frontend code.

## Verification

After deploy, regenerate posts for:

- Shakira → expect parents `William Mebarak Chadid (Father) & Nidia Ripoll Torrado (Mother)`; spouse row: `Lucien Laviscount (2024–Present), Gerard Piqué (2011–2022), Antonio de la Rúa (2000–2010) & Osvaldo Ríos (1990s) (Never Married)`.
- Rihanna → expect spouse row `A$AP Rocky (2020–Present) (Never Married)`.
- Tom Cruise → expect parents both rendered with (Father)/(Mother); spouse list with `(m. YYYY–YYYY)` unchanged.
- A subject where only one parent is publicly known → expect `Name (Father)` or `Name (Mother)` only.
- A subject with no parent or partner info → expect `Not publicly disclosed`.

Confirm in edge function logs that `Bio: wikidata P22/P25` resolves both labels separately and that the new `formatPartnersDisplay` path is hit when P26 is empty.
