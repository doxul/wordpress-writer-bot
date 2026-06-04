## Goal

Two general fixes in `supabase/functions/generate-post/index.ts` — no subject-specific code, applies to every post.

1. **Children field** — always rendered as `N - Name1 (Son) & Name2 (Daughter) & …`, with names + genders sourced authoritatively from Wikidata. Stops "Liu Kang, Etta Ng"–style hallucinations.
2. **Featured image** — ensure Jackie-Chan-style cases don't end up with no image; tighten the cascade so the final fallback tier always returns a working hot-linked image instead of empty string when at least one on-subject candidate exists.

## Part 1 — Children resolver (general)

### New pipeline (same shape as the spouse pipeline)

For every subject, run in order; stop when a high-confidence list is produced:

1. **Wikidata P40 (children)** — authoritative.
   - For each child QID, batch-fetch `labels.en` and `P21` (gender) in a single `wbgetentities` call (`props=labels|claims`).
   - Map gender QID → label: `Q6581097` = Son, `Q6581072` = Daughter, anything else = `Child`.
   - Filter out self-name matches and empty labels.
2. **Wikipedia infobox `children =`** — parse wikitext for `{{plainlist}}`/`[[Name]]` entries. Gender is unknown here → label each as `Child` (will get upgraded if Wikidata later resolves).
3. **Web-snippet extractor** — only if 1 and 2 are empty. Reuse existing strict extractor; mark gender from the keyword that introduced the name (`son` → Son, `daughter` → Daughter, otherwise `Child`). Require subject's own name in the same snippet and ≥1 capitalized two-word name.
4. **Confidence gate** — require Wikidata, Wikipedia infobox, or ≥2 agreeing snippets. Otherwise `Not publicly disclosed`.

### Output formatter (single function used everywhere)

`formatChildrenDisplay(entries: { name: string; gender: 'Son'|'Daughter'|'Child' }[])`:

- Empty → `Not publicly disclosed`.
- 1 entry  → `1 - Jaycee Chan (Son)`
- 2 entries → `2 - Jaycee Chan (Son) & Etta Ng Chok Lam (Daughter)`
- 3+ entries → `3 - Name1 (Son), Name2 (Daughter) & Name3 (Child)`
- Count is always entries.length; never falls back to a bare integer.

### Code changes (single file)

`supabase/functions/generate-post/index.ts`:

- Replace the existing P40 resolver blocks (≈ lines 6423–6434 and 9228–9234) with a shared `resolveChildrenFromWikidata(name, childIds)` that returns `{name, gender}[]` using a combined labels+P21 batch fetch.
- Add `resolveChildrenFromInfobox(wikiTitle)` parsing `children =` (already partially done at 7237/7293 — consolidate).
- Add `resolveChildrenFromSnippets(name, snippets)` mirroring the spouse snippet extractor with the same subject-proximity guard already present at lines 6916–7046.
- Add `formatChildrenDisplay(entries)`.
- Store the structured list on `bioData.childrenList` (new internal field). Keep `bioData.children` as the string for back-compat in prompts, but always derive it from `formatChildrenDisplay(childrenList)` at the point where the glance row is built (line 9500). Replace `titleCaseGlance(bioData.children || 'Unknown')` with the formatted output.
- Update all AI prompts that reference `children` (lines 7604, 7719, 7940, 8476) to say: *"return JSON `{children: [{name, gender}]}` — gender must be Son/Daughter/Child; only include children explicitly identified as THIS subject's child by name in the source text."* The AI path becomes another input to the same confidence gate, not the final source of truth.
- Drop the legacy "N (incl. A, B)" formatting at 6428 and 9232 — replaced by `formatChildrenDisplay`.
- Apply the same self-name filter and `looksPersonish` validation already used for spouse.

### Why this fixes Jackie Chan

Wikidata `Q9191` (Jackie Chan) has `P40` → Jaycee Chan (`Q452251`, P21=male) and Etta Ng Chok Lam (`Q24287321`, P21=female). The current resolver only fetches labels and falls back to noisy snippet text when something goes wrong, which is how "Liu Kang" (a Mortal Kombat character name) leaked in. Wikidata-first + gender fetch + strict format eliminates that path for every subject.

## Part 2 — Featured-image fallback hardening (general)

`supabase/functions/generate-post/index.ts`, `searchFeaturedImage` (≈ lines 2114–2314):

- Keep the existing solo/portrait preference and group-hint demotion (already in memory).
- At the final tier (line 2307 `oldFallback` branch and 2312 "no result" branch), instead of returning `''`:
  1. Re-run the search with the bare subject name + `"portrait"` query as a last-resort pass.
  2. If at least one on-subject candidate was seen during the cascade (even if vision rejected it as "old" or "group"), return the highest-scoring one through the `images.weserv.nl` proxy rather than dropping the image entirely. Empty string only when literally zero on-subject candidates were ever fetched.
- Add a single log line `Image fallback tier reached: chose=<url|none>` so future debugging doesn't require re-tracing the cascade.

No changes to: image source order (Google → Bing → DuckDuckGo), hot-link proxy, AI-image suppression, or `post-images` bucket policy. All locked rules from project memory remain intact.

## Out of scope

- Spouse pipeline (already generalized in the previous round).
- Template prompts / layouts (locked).
- DB schema, RLS, auth, frontend code.
- Other AI providers / prompt models.

## Verification

After deploy, regenerate posts for:

- Jackie Chan → expect `2 - Jaycee Chan (Son) & Etta Ng Chok Lam (Daughter)` and a hot-linked featured image.
- Tom Cruise → expect `1 - Suri Cruise (Daughter)`.
- Shahrukh Khan → expect `3 - Aryan Khan (Son), Suhana Khan (Daughter) & AbRam Khan (Son)`.
- One lesser-known subject with only Wikipedia infobox data → expect `N - Name (Child)` format, no AI fabrication.
- One subject with no public child info → expect `Not publicly disclosed`.

Confirm in edge-function logs that the new `Image fallback tier reached:` line appears and `Bio: wikidata P40` resolves with gender labels for each verified case.
