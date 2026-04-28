## Why Ron Paul shows "Unknown" everywhere

The "At a Glance" table is built in `supabase/functions/generate-post/index.ts` (lines ~1775–2210) by a Perplexity-only pipeline:

1. **Step A** — fires 6 Perplexity queries about the person.
2. **Step B** — sends those snippets to Perplexity (`sonar-pro`) and asks for a JSON of bio facts.
3. **Step C** — regex fallback on raw snippets.

For Ron Paul, the published post shows `Date of Birth / Birth Place / Nationality / Spouse / Children / Parents` = **Unknown**, even though Google's Knowledge Panel has all of it (born Aug 20, 1935, Pittsburgh PA, wife Carol Wells, 5 children including Rand Paul, etc.). Perplexity's snippets for this query mostly returned political-career commentary instead of vital-stats facts, so the JSON extractor defaulted everything to "Unknown".

Fix: scrape Google's Knowledge Panel directly first, then fall back to Perplexity.

## Plan

Single file: `supabase/functions/generate-post/index.ts`. No DB / template / UI / prompt changes. No connector required.

### 1. New helper: `fetchGoogleKnowledgePanel(name)`

- `GET https://www.google.com/search?q=<name>&hl=en&gl=us&pws=0`
- Headers: realistic desktop Chrome `User-Agent`, `Accept-Language: en-US,en;q=0.9`, `Accept: text/html,...`.
- Timeout 8s. If status ≠ 200 or body < 5KB or contains a CAPTCHA marker (`/sorry/`, `unusual traffic`), return `null`.
- Parse the HTML for Knowledge Panel labeled rows. Google uses fairly stable label patterns inside the right-rail KP — extract via regex on the rendered HTML/text:
  - `Born:?\s*(.+?)(?:<|\n)` → split into `birthDate` + `birthPlace` (handles `August 20, 1935 (age 90), Pittsburgh, PA`)
  - `Full name:?\s*(.+)` → `fullName`
  - `Height:?\s*(.+)` → `height` (normalize `5′ 11″` → `5'11" (180 cm)`)
  - `Spouse:?\s*(.+)` → `spouse` (with marriage years if present)
  - `Children:?\s*(.+)` → `children`
  - `Parents:?\s*(.+)` → `parents`
  - `Nationality:?\s*(.+)` → `nationality`
  - `Profession|Occupation|Known for:?\s*(.+)` → `profession`
- Strip HTML tags from each captured value, collapse whitespace, decode entities.
- Returns: `{ fullName?, birthDate?, birthPlace?, nationality?, height?, spouse?, children?, parents?, profession? }` with only the fields actually found.

### 2. Wire it into the bio pipeline as primary source

Where Step B runs (lines ~1841–1891):

1. Add `fetchGoogleKnowledgePanel(bioSearchName)` to the existing `Promise.all` at line 1822 (zero added latency).
2. Build `bioData` in this priority order, **field by field**:
   - **Google KP** (new, primary)
   - **Perplexity Step B JSON** (existing, fallback #1)
   - **Regex Step C on snippets** (existing, fallback #2)
3. Existing sanitize step at line 2002 stays.

A field is only filled by Perplexity/regex if Google didn't return it.

### 3. Don't touch socials

Instagram / Facebook / X / YouTube / TikTok logic at line ~2040 stays as-is.

### 4. Logging

- `Google KP: status=200, bytes=X, parsedFields=[birthDate, birthPlace, ...]`
- `Google KP: blocked or empty — falling back to Perplexity` when `null`.
- `Bio merge sources: birthDate=google, height=perplexity, parents=regex` — one summary line per generation so we can audit.

### 5. Validation

- Regenerate Ron Paul (test mode, no publish) → confirm Date of Birth, Birth Place, Nationality, Height, Spouse, Children, Parents all populate from Google.
- Spot-check a less-famous name (no KP) → confirm Perplexity fallback still fills the table.
- Confirm log line shows `google` as source for the famous case and `perplexity` for the obscure one.

### Out of scope

- No re-publish of historical Ron Paul post (stays as-is unless you ask).
- No Firecrawl, no new connectors, no new secrets.
- No template, prompt, DB, UI, or bulk-generate changes.
- Listicle / Recipe / Info List untouched.
