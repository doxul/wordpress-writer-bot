# Fix missing profile links, and add IMDb / Wikipedia for lesser-known people

## Why the boxes are near-empty

Confirmed in `supabase/functions/generate-post/index.ts`:

- The Profiles step for a real person calls `searchSocialsViaSearlo` (~1689), but since the "one paid search per post" change its internal `searlo()` no longer runs a search — it only reads links out of the single shared evidence pool, and that pool was built from a **"<name> net worth"** query. Money articles rarely link Instagram or Facebook, so for lesser-known names it returns nothing.
- The only fallback is `searchGoogleSocialProfiles` (~1825): a single raw Google HTML request. Google frequently answers a bot request with a consent/429 page, so it returns nothing or one lucky link — which is exactly the "only TikTok" result on the Bourgeois post.
- Wikidata already gives official handles for free (`wikidataSocials`, ~5451) but that helper is currently used **only for fictional subjects**. Real people never get it.
- There is no IMDb or Wikipedia fallback anywhere in the Profiles box today.

Net effect: Annie Monroe → 0 links, Laurent & Larry → 1, DC Curry → missing Instagram/X, even though Google shows them.

## The fix (all free first, paid only as a last resort)

Order for every real person:

1. **Wikidata official handles** — reuse the existing free social-claims helper on the subject's own encyclopedia entry (Instagram, X, Facebook, YouTube, TikTok, official website). Costs nothing, and these are the accounts the person actually owns.
2. **Free multi-engine scrape** — instead of Google alone, query Bing, DuckDuckGo and Yahoo HTML in parallel (the same free pattern already used for net-worth snippets) with a `site:instagram.com OR site:facebook.com OR …` style query, then harvest profile URLs from all three. Multiple engines means one blocked engine no longer empties the box.
3. **Shared pool** — keep reading pooled links as today (still 0 credits).
4. **Paid search — only if steps 1–3 found nothing at all**, one refine query on the person's name with the platform filters, and skipped entirely when the search account is out of credits. Typical cost stays 1–2 credits per post.

Every candidate still passes the existing checks: real platform URL, non-reserved handle, and a name-plausibility check against the subject's name so stranger accounts are discarded rather than shown.

## IMDb and Wikipedia tiles

When fewer than two social accounts survive, the Profiles box adds the reference links we already fetched for free:

- **IMDb** — from the subject's encyclopedia record (IMDb ID), or the IMDb name URL already found by the existing IMDb bio step.
- **Wikipedia** — the article URL resolved during research.
- **Official website** — when the record has one.

Same tile styling as the social tiles, so no layout change. If nothing at all is found, the box is still left out rather than shown empty.

## The three posts you linked

After the change, re-generate Annie Monroe, Laurent and Larry Bourgeois, and DC Curry in place and confirm each Profiles box shows the accounts that Google shows, plus IMDb/Wikipedia where socials are thin. Report the search credits each one spent.

## Technical notes

- `supabase/functions/generate-post/index.ts`
  - New `freeSocialScrape(name)`: Bing + DDG + Yahoo HTML in parallel, reusing the matcher/reserved-path table already defined in `searchSocialsViaSearlo`; extract that matcher list to a module-level constant so both functions share it.
  - Real-person branch (~11686): run `wikidataSocials(subjectQid)` → `freeSocialScrape` → pooled `searchSocialsViaSearlo` → single `refineEvidencePool` paid query only if still zero and `!searloCreditsExhausted`.
  - Reuse `handleMatchesOwner` for the plausibility guard on real subjects too.
  - New `profilesExtras = { imdb?, wikipedia?, website? }` populated from the existing Wikidata/IMDb/Wikipedia research results; rendered as extra tiles in the Profiles section (~13248) when `visibleSocials.length < 2`.
  - Bump `BUILD_TAG`, redeploy `generate-post`. No prompt, template layout, or schema changes.
