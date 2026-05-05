## Why Dreka Gates' table is empty (the real cause)

You're right — Searlo is the Google scraper. Looking at the actual cascade in `generate-post/index.ts`:

1. **`fetchGoogleKnowledgePanel()`** (L1876) — direct unauthenticated `fetch("google.com/search")` from the edge function. Google blocks this almost every time (`"Google KP: blocked or empty"`) → returns `null`.
2. **Bing / DDG / Wikipedia / Wikidata** — Dreka Gates has no Wikidata entity and no real Bing knowledge card → mostly empty.
3. **Searlo** (L2828) only runs as a *gated fallback*: 
   - The initial `fetchSearloWeb(name)` call only happens if `missingFacts.length > 0` (it is, so it runs).
   - But **the dedicated socials probe only fires when 2+ socials are still missing AFTER the bio probes consume the call cap (`SEARLO_MAX_CALLS = 8`)**. With 8 bio probes ahead of it, the socials probe rarely runs.
   - The first `extractSearloSocials` only scans the *first* response's JSON blob — which usually has 0–1 socials.
4. The Mistral pass over Searlo snippets (L2907) only activates if `searloRawSnippets.length > 0` AND extracts conservatively.

So: Google KP scrape is dead weight, Searlo isn't being given the Google-KP-replacement role it should have, and socials are starved by the call budget.

## Fix (one file: `supabase/functions/generate-post/index.ts`)

### 1. Make Searlo the primary Google source, drop the direct-fetch Google scrape

- **Delete** the `fetchGoogleKnowledgePanel()` direct-fetch path and its call site in the cascade. It's blocked >95% of the time and pollutes logs.
- **Replace it with `fetchSearloKnowledgePanel(name)`** that runs FIRST in the cascade (before Bing/DDG/Wikipedia). This call:
  - Hits `https://api.searlo.tech/api/v1/search/web?q=<name>&limit=10` (the existing `fetchSearloWeb` helper).
  - Runs `extractSearloKnowledge` (KP block) + `extractSearloSnippets` (regex over snippets) + `extractSearloSocials` on the SAME response — no extra calls, no cap impact.
  - Merges with source tag `searlo-primary`.
- The remaining Searlo "Step 5" code becomes a true *gap-filler*, not the only Searlo entry point.

### 2. Reorder Searlo probes so socials get fair share of the call budget

Current order (8 probes for bio, then socials only if budget left):
- fullName → birthDate → height → profession → spouse → children → parents → gender → [socials probe]

New order:
- **Always run dedicated socials probe FIRST when socials still missing**, with `site:` operators (the existing `siteQuery`).
- Then run bio probes only for fields still missing after the primary call + targeted socials.
- Bump `SEARLO_MAX_CALLS` from 8 to 10 to give socials breathing room.

### 3. Add a Searlo "Knowledge Graph" probe specifically for socials + DOB + height

Single Searlo query: `"<name>" official instagram facebook twitter youtube tiktok` 
- This usually triggers Google's "People also search for" + social card cluster, which Searlo serializes into the items[] / KB block.
- Run `extractSearloSocials` AND `extractSearloSnippets` on it.

### 4. Body-mining last-resort fallback (still keep this, as previously approved)

After `articleContent` is built (~L3113) and BEFORE the glance render (~L3573):
- If any glance field is still empty/"Unknown", strip the article HTML to plain text (max 12k chars).
- Run the existing Searlo-style snippet regexes (L2647–2697) on it for spouse / children / parents / fullName / birthDate / birthPlace / height / nationality / profession / gender. Apply the same validators (common-noun rejection, capitalized-name requirement).
- If still missing, ONE Mistral call (8s timeout, single attempt, try/catch): "Extract these fields about `<name>` using ONLY the article text below. JSON only. Use Unknown if not stated. Don't invent." — re-run sanitizers.
- Log: `body-mine: filled [...] via regex; [...] via mistral; still unknown: [...]`.

This guarantees that if "Personal Life" / "Family" sections of the generated article mention spouse/children/parents, they reach the table.

### 5. Logging

Replace the noisy `Google KP: blocked or empty` logs with:
- `searlo-primary: filled [fullName, birthDate, height, spouse, instagram, facebook, ...]`
- `searlo-socials probe: filled [youtube, tiktok]`
- `body-mine: filled [parents] via regex`

## Out of scope

- Templates, prompts, DB schema, UI: untouched.
- No Firecrawl. No new connectors. No new secrets — Searlo is already wired.
- Other templates (Listicle, Recipe, Info List): untouched.

## Validation

After deploy, regenerate Dreka Gates with `skip_duplicate_check=true`. Expected logs:
- `searlo-primary: filled [fullName, birthDate, height, spouse, ...]`
- `searlo-socials probe: filled [instagram, facebook, twitter, youtube, tiktok]`
- Glance table populated, Profiles row shows real social links.
- Spot-check Piper Rockelle, Ron Paul, Chuck D — no regression (they previously got data via Searlo too; now they get it on probe #1 instead of #5).
