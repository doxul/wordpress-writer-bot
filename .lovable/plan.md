## Phase 1: Drop Firecrawl, replace with Searlo for social profile harvesting

Goal: eliminate Firecrawl from the Net Worth pipeline with zero quality loss. Firecrawl is only used to render Google SERPs and extract outbound Instagram/Facebook/X/YouTube/TikTok URLs — Searlo already returns structured Google results with the same URLs.

### What changes

In `supabase/functions/generate-post/index.ts`:

1. **Add new helper `searchSocialsViaSearlo(name)`** (near the existing `searchGoogleSocialsViaFirecrawl` at line 713). Same return shape: `{ instagram?, facebook?, twitter?, youtube?, tiktok? }`. Internally:
   - Run up to 3 Searlo web-search queries in parallel (reusing the existing `fetchSearloWeb` pattern + same 600ms gating + cap):
     - Query A: `"{name}" site:instagram.com OR site:facebook.com OR site:twitter.com OR site:x.com OR site:tiktok.com`
     - Query B: `"{name}" official youtube channel site:youtube.com`
     - Query C (only if A returned <2 platforms): `"{name}" instagram facebook tiktok`
   - Collect `link` fields from all results, then run them through the **exact same matchers + reserved-path filters + canonical URL builders** that already exist in `searchGoogleSocialsViaFirecrawl` (lines 723–741, `pickFromLinks` at 771). Copy that block verbatim into the new helper — it's already battle-tested.
   - Return whatever was matched.

2. **Rewire the call site at line 4506**. Replace:
   ```
   const fcSocials = await searchGoogleSocialsViaFirecrawl(bioSearchName);
   ```
   with:
   ```
   const fcSocials = await searchSocialsViaSearlo(bioSearchName);
   ```
   Keep the same merge logic (lines 4507–4525) and keep `searchGoogleSocialProfiles` (raw Google HTML) as the existing zero-result fallback. Log prefix changes from `Firecrawl socials picked` → `Searlo socials picked`.

3. **Searlo call budget**. Raise `SEARLO_MAX_CALLS` (line 3260) from 10 → 15 so the 3 new socials queries don't starve the existing bio cascade. Net cost is still well below the 6 Perplexity Sonar calls being avoided in Phase 2 — and Searlo per-call cost is a small fraction of either Perplexity or Firecrawl.

4. **Delete dead code**: remove `searchGoogleSocialsViaFirecrawl` (lines 713–824) entirely. Remove any other `FIRECRAWL_API_KEY` reads in this file (`rg` confirmed only those two occurrences). Leave the env var itself in the project — it's harmless and other functions/templates may still reference it.

### What does NOT change

- Net Worth template structure, prompts, headings — locked.
- `runBioCascade` (Google KP → Bing → DuckDuckGo → Wikipedia → Searlo). Untouched.
- Perplexity bio pipeline (`bioQueries`). Untouched. Phase 2 handles it.
- All other social-URL validation (lines 4530+) — same matchers, same domain checks, same handle sanitization.
- Other edge functions that use Firecrawl (if any) — out of scope.

### Acceptance check

After deploying, generate one Net Worth article and inspect logs:
- `Searlo socials picked: N` appears instead of `Firecrawl socials picked: N`.
- `N` is ≥ what Firecrawl was finding on average (2–4).
- No `FIRECRAWL_API_KEY` log lines remain.
- `Searlo: cap reached` should NOT fire on a normal article (15-call cap should hold).

### Risks

- **Searlo rate limits**: adding 2–3 calls per article on top of the existing bio cascade could push some articles over the 600ms gate and add ~2s latency. The retry/backoff in `fetchSearloWeb` already handles 429s.
- **Different SERP shape**: Searlo returns 10 organic results; Firecrawl returned the entire rendered SERP including knowledge-panel outbound links. Mitigation: query A explicitly targets each social domain via `site:`, which is the most reliable way to surface those URLs through any search API.

### Out of scope (Phase 2, separate plan)

- Removing Perplexity from the At a Glance bio pipeline.
- Consolidating the 6 `bioQueries` Sonar calls.
- Any template / prompt edits.
