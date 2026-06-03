# Featured image — three follow-up fixes

All three symptoms come from `supabase/functions/generate-post/index.ts` → `searchFeaturedImage` (lines 1576–1775). The DC Curry / parents fix shipped (`BUILD_TAG=v2026-06-04-image-subject-and-parents-guard-r1`), but specific edge cases are slipping through. Confirmed each post via the live HTML and the `posts` table.

## Bug A — DC Curry image is Steph Curry

**Picked URL** (post `d66f01da…`): `people.com/.../steph-curry-met-gala-arrivals-2026-2-...jpg`

- Subject `dc curry` produces `subjTokens = ["dc","curry"]` (short-token branch).
- `isOnSubject` correctly **rejects** the URL — it contains `curry` but not `dc`.
- Falls through to `softFallback` (line 1737). softFallback only requires `subjLastToken` ("curry"). The URL contains "curry" → accepted. Result: Steph Curry photo published.
- (User also reports "image not showing" — the People.com thmb URL has unescaped `():` chars; weserv often 404s these. Eliminating the wrong pick removes the symptom; no need to touch weserv.)

**Fix:** Apply the same multi-token rule to `softFallback` as `isOnSubject`. For subjects with ≥2 tokens, the soft-fallback URL must contain **all** subject tokens (not just the last name). For single-token subjects, keep the current last-name rule.

```ts
// inside runPass(), replace the current softFallback assignment:
if (!softFallback) {
  const u2 = u.toLowerCase();
  const ok = subjTokens.length >= 2
    ? subjTokens.every(t => u2.includes(t))
    : (subjLastToken ? u2.includes(subjLastToken) : false);
  if (ok) softFallback = u;
}
```

This guarantees no soft fallback can ever be picked unless the URL itself satisfies the same multi-token test as a fresh hit.

## Bug B — Laurent & Larry Bourgeois shows a generic WWD photo

**Picked URL** (post `0d57c3c5…`): `wwd.com/wp-content/uploads/2026/05/P106068Q.jpg`

- Subject tokens: `laurent`, `larry`, `bourgeois` (all ≥4). URL contains none.
- Cannot be `isOnSubject`, cannot be `softFallback` once Bug A is patched. So today's leak is solely through soft fallback (the URL contains no subject token at all — currently slipping only because the soft-fallback last-name check passes when `subjLastToken` happens to be a short token or empty; in this case `bioSearchName` likely normalised to "Les Twins" via Wikipedia, giving `subjLastToken="twins"` and a URL with no "twins" — yet the image was still chosen).

**Root cause:** when `bioSearchName` changes the subject (e.g. "laurent and larry bourgeois" → "Les Twins"), the image search is run with the new name but `subjTokens` no longer overlaps with anything the engines return for the original query. The function still returns *something* via `softFallback` because the check is per-URL and lossy.

**Fix:** 
1. Bug A's tightening already blocks this specific URL ("twins" not in URL).
2. Additionally, when neither `freshHits`, `groupFallback`, nor a token-validated `softFallback` exists, **return an empty string** (already the behaviour). The publisher already handles a missing featured image. Add an explicit log: `Image: no on-subject result for "<subject>" — publishing without featured image`.

Net effect: Bourgeois post publishes with no featured image instead of a wrong one. Acceptable per existing publisher fallback.

## Bug C — Walter Wang shows an old photo

**Picked URL** (post `d952bed4…`): `iconnect007.com/application/files/9817/0567/4843/Walter_Wang.jpg`

- URL contains `Walter_Wang` → `isOnSubject` passes.
- URL has **no** year token → `isOldImage` returns false → treated as fresh.
- File is actually ~2014 vintage but the path encodes no date, so the heuristic can't tell.

**Fix:** add a positive-recency preference rather than an age rejection.

1. Re-rank `freshHits` so URLs whose path contains the current year or the prior 2 years (`/2026/`, `/2025/`, `/2024/`) come first.
2. When choosing the primary image, prefer (in order): Pass-A recent-year-tagged hit → Pass-A hit → Pass-B recent-year-tagged hit → Pass-B hit.

Implementation:

```ts
const RECENT_YEAR_RE = new RegExp(`/(?:${currentYear}|${currentYear-1}|${currentYear-2})/`);
const score = (u: string) => (RECENT_YEAR_RE.test(u) ? 0 : 1);
const sortedFresh = [...freshHits].sort((a, b) => score(a) - score(b));
const sortedPassA = [...passAHits].sort((a, b) => score(a) - score(b));
const primary = sortedPassA[0] || sortedFresh[0];
```

This keeps the Walter_Wang.jpg URL as a valid candidate but moves any 2025/2026-pathed alternative ahead of it. If only undated candidates exist, behaviour is unchanged.

## Out of scope
- No template/layout/prompt changes.
- No new image sources (Google → Bing → DDG order preserved). No AI image gen, no FIFU, no Cloud upload — hot-link via `images.weserv.nl` stays.
- No bio-cascade changes; the parents/profession issues on these posts are separate from image selection.

## Verification
1. Bump `BUILD_TAG` and `BULK_BUILD_TAG` to `v2026-06-04-image-softfallback-and-recency-r2`.
2. Deploy `generate-post` and `bulk-generate`.
3. Regenerate the three posts and confirm:
   - DC Curry → image URL does **not** contain "steph", and contains both "dc" and "curry" (or no featured image is published).
   - Les Twins / Bourgeois → image contains "bourgeois" / "twins" or is empty (no WWD generic).
   - Walter Wang → image URL path contains `/2024/`, `/2025/`, or `/2026/` when such a result exists; otherwise unchanged.
4. Spot-check one already-correct post (no surname tied to a celebrity) to confirm no regression.