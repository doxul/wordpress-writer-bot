# Fix DC Curry post: irrelevant image + missing parents

Two unrelated bugs in `supabase/functions/generate-post/index.ts` caused by overly aggressive guards. Both surfaced on the DC Curry (Dell Curry) post.

## Bug 1 — Irrelevant featured image

### Root cause
- `searchFeaturedImage` (≈ line 1576) builds `subjTokens` by filtering subject tokens to length ≥ 4. For "DC Curry" → only `["curry"]` survives. The multi-token guard is bypassed, so `isOnSubject` accepts any URL containing the word "curry" (food, Steph Curry, etc.).
- The image search uses raw `subjectName` ("DC Curry"). Search engines read "DC" as Washington DC, so results are dominated by off-topic images.
- The bio cascade normalizes the name to "Dell Curry" via Wikipedia search (`bioSearchName`), but `subjectName` used for image search is never updated to the canonical name.
- When no result passes `isOnSubject`, `softFallback` accepts anything from any engine with zero subject filtering.

### Fix
1. **Use canonical name for image search.** After `bioSearchName` is resolved (or after `resolveCanonical` runs), pass the canonical full name (e.g. "Dell Curry") to `searchFeaturedImage` instead of raw `subjectName`. If canonical resolution hasn't happened yet at the image-search call site, run a lightweight Wikipedia title lookup first (same one already used by `bioSearchName`) and use that.
2. **Tighten `isOnSubject` for short-token subjects.** Lower the token-length floor from 4 to 2 when the subject has any token < 4 chars, so short tokens like "DC" still participate. Also require the last name to be present in the URL/title for single-effective-token cases.
3. **Constrain `softFallback`.** Require the soft fallback hit to contain at least the subject's last name in the URL OR alt/title; if nothing qualifies, return no image rather than a random one. (Existing publisher already handles missing featured image gracefully.)

No prompt or template changes. No image-source changes (Google → Bing → DDG order preserved). No AI image generation, no FIFU, no Cloud upload — hot-link via `images.weserv.nl` remains.

## Bug 2 — Parents "Not publicly disclosed" despite Google showing them

### Root cause
- `extractSearloSnippets` (line 6403) discards any parents value that contains the subject's own last name:
  ```ts
  if (pv && containsSubjectLast(pv)) { pv = ''; }
  ```
  Dell Curry's parents ("Lacy Kirk Curry, Dorothy Davis Curry") both end in "Curry", so the entire value is wiped. This guard was meant to stop the subject's own name leaking into the parents field; it's too broad and rejects the common case where parents share the child's surname.
- Wikidata has no P22/P25 claims for Dell Curry, and his Wikipedia infobox has no Parents row, so Searlo is the only source — and Searlo is being silently rejected.

### Fix
1. **Replace `containsSubjectLast` rejection with a per-segment guard:** for each comma-separated parent name, reject the segment only if it equals or contains the subject's **full name** (e.g. "Dell Curry"), not just the last name. Sharing the surname is expected and must be allowed.
2. **Apply the same fix to any sibling/children/spouse guards** that use `containsSubjectLast` indiscriminately (audit lines 6379–6423 and similar). Spouse/children may also share the surname; only reject when the segment equals the subject's full name.
3. **Add a log line** when a parent segment is rejected so future failures are visible (`Bio: rejected parents segment "X" — equals subject's full name`).

No change to cascade order (Wikipedia+Wikidata → IMDb → FamousBirthdays → Bing+DDG+Yahoo → Searlo). No new sources. No prompt edits.

## Verification
1. Bump `BUILD_TAG` and `BULK_BUILD_TAG` to `v2026-06-04-image-subject-and-parents-guard-r1`.
2. Deploy both edge functions.
3. Regenerate the DC Curry post:
   - Confirm featured image URL matches Dell Curry (not generic Curry/Washington DC).
   - Confirm Parents row shows "Lacy Kirk Curry, Dorothy Davis Curry" (or similar from Searlo).
4. Spot-check 2 unrelated posts (one with no surname overlap, one already correct) to confirm no regression.

## Out of scope
- No template/layout/prompt changes.
- No changes to bio cascade ordering.
- No changes to Searlo query strings.
- No DB schema changes.
