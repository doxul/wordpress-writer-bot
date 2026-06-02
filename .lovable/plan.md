# Tom Cruise post — why each issue is happening, and the fix

I pulled the actual published post (`eedfd5bd…`) from the database and traced each field through `generate-post/index.ts`. Here is what is really happening, and why our previous "fixes" didn't cover these specific cases.

---

## 1. Old featured image (Top Gun 1986 from People.com)

**What the post got:** `people.com/.../tom-cruise-top-gun-1986-tout-051324-…jpg`

**Why:**
- `searchFeaturedImage()` (line 1555) calls Google → Bing → DDG in order, using the query `Tom cruise` (suffix `net worth` stripped).
- It accepts the **first** URL whose path contains any 4+ char token of the subject ("tom" or "cruise"). The People.com URL contains "cruise", so it's returned immediately.
- There is **no recency filter, no year preference, no "current year" boost, and no aspect-ratio / size check**. Whatever the scraped HTML returns first wins — and Bing's async endpoint often surfaces old editorial photos for famous names.

**Fix:**
- Add a year-aware query rotation: try `"<name>" 2026`, `"<name>" 2025`, `"<name> recent photo"` before the bare name.
- Reject candidates whose URL/filename contains an explicit old-year token (`1980` – `current_year − 5`) when a newer candidate is available.
- Prefer Bing/Google results that come from the "recent" tab (`&qft=+filterui:age-lt43200` for Bing → past month/year, and `&tbs=qdr:y` for Google) on the first pass; fall back to the unfiltered pass if nothing is found.
- Keep all existing behavior (still hot-link, never re-upload, never AI-generate) per the locked rule.

---

## 2. Birth Place shows only "Syracuse" (not "Syracuse, New York, USA")

**What the post got:** `Syracuse`

**Why:**
- Wikidata cascade (line 5267) reads `P19` (place of birth) and resolves the single Q-id to its English label → `"Syracuse"`.
- We never walk **P131** (located in administrative entity) up to the state, or **P17** (country) on that entity. So we always lose the state + country.

**Fix:**
- After resolving the `P19` city Q-id, fetch that entity's `P131` (admin unit, usually the U.S. state) and `P17` (country), then format as `City, State, Country` (e.g. `Syracuse, New York, USA`).
- Cap to 3 components, dedupe, and gracefully degrade if any level is missing (e.g. `City, Country`).
- Apply the same join in the JSON-LD / infobox parser fallbacks so `birthPlace` from those sources also gets normalized when only the city is present.

---

## 3. Children & Parents say "Not publicly disclosed"

**What the post got:** both rows = `Not publicly disclosed`

**Why:**
- Tom Cruise's Wikidata entity (Q37079) **does** have `P40` children (Isabella, Connor, Suri) and `P22`/`P25` parents (Thomas Mapother III, Mary Lee Pfeiffer), so this should have resolved.
- The downstream fallback at line 7500 replaces any remaining `Unknown` with `Not publicly disclosed`. That means `bioData.children` / `bioData.parents` were `'Unknown'` (or empty) when the glance table was built.
- Most likely cause for this post: the Wikipedia → Wikidata Q-id lookup matched on the **post title casing** (`Tom cruise`) and either missed Q37079 or the second `wbgetentities` label batch failed silently (its `catch` swallows the error with no log). When that batch fails, children/parents/spouse/etc. all silently fall back to "Unknown" while `birthPlace` (already partially set) survives — which matches exactly what we see.
- Secondary cause: even when Wikidata returns children, we do `names.length <= 3 ? join : "N (incl. …)"` and skip self-name filtering edge cases. The IMDb/FamousBirthdays/Searlo stages of the cascade do not populate `children` / `parents` at all, so a single Wikidata miss = empty rows forever.

**Fix:**
- Always normalize the bio-cascade subject name (`titleCase`, trim, drop "net worth"/"bio"/etc.) **before** the Wikipedia title lookup, so casing like "Tom cruise" still resolves to Q37079.
- In the Wikidata stage, log the `wbgetentities` label-batch failure instead of swallowing it, and retry once on failure.
- Add a small fallback in the bio cascade: if `children` is still empty after Wikidata, parse the Wikipedia REST summary / infobox HTML for `Children:` / `Parents:` lines (the parser at line 4850 already has the regexes — just needs to actually be called for these two fields when Wikidata returned nothing).
- Keep the "Not publicly disclosed" final guard, but only as a true last resort (after all four sources have been tried).

---

## Files to touch

- `supabase/functions/generate-post/index.ts`
  - `searchFeaturedImage` / `searchBingImage` / `searchGoogleImage` — recency-aware queries + old-year rejection.
  - Wikidata cascade (~line 5265–5318) — resolve `P131` + `P17` for birthplace; log + retry label batch; normalize subject name; add Wikipedia-infobox fallback for `children` / `parents`.

No DB schema changes. No template changes. No publish-flow changes (still hot-linking via `publish-post`).

---

## Why "we fixed this before" but it keeps coming back

The previous fixes targeted **different sources** in the cascade (Searlo/IMDb/FamousBirthdays) and the **final guard** ("Not publicly disclosed"). The Wikidata stage — which is the only source that actually has children/parents/birthplace for most celebrities — has two silent-failure paths (swallowed catch on label batch, no P131/P17 walk) that have never been touched. Until those are fixed, any celebrity whose Wikidata label batch hiccups or whose city Q-id we don't enrich will keep landing on "Not publicly disclosed" + city-only birthplace.
