## What's actually happening (verified against the live posts)

I inspected the three URLs. Each issue has a distinct root cause.

### 1. Pepi Sonuga — wrong person in featured image
Published image is `bostonherald.com/.../MUNDIAL_RICARDO_PEPI_98542.jpg` — that's **Ricardo Pepi** (US soccer player), not **Pepi Sonuga** (actress).

Root cause is in `searchFeaturedImage` → `isOnSubject` (lines 1580–1587). It tokenizes the subject ("pepi sonuga" → `["pepi","sonuga"]`) and accepts the URL if **any** token is present (`subjTokens.some(...)`). The URL contains "PEPI" but not "SONUGA", so it passes. For multi-token names this is too loose — it lets unrelated people with one matching token win.

### 2. Jackie Chan — image is a "Bleeding Steel" movie still, not a portrait
Published image is `inikata.co.id/.../sinopsis-bleeding-steel-aksi-heroik-jackie-chan...webp` (Indonesian article about a Jackie Chan film). Pass A's queries (`"Jackie Chan 2026"`, `"… 2025"`, etc.) surfaced an editorial article photo from a low-quality source instead of a portrait. The URL tokens contain "jackie" and "chan" so it passed every guard.

This is a quality problem, not a wrong-person problem: Pass A doesn't prefer portrait-style sources or filter out obvious film-still / article-thumbnail URLs.

### 3. Shah Rukh Khan — featured image not showing at all
Published image proxy URL returns **HTTP 404 from `images.weserv.nl`** even though the original `filmfare.wwmindia.com` image returns 200. weserv is rejecting that host/path. We currently store alternates in `searchFeaturedImage._lastAlternates` but never re-validate the primary through weserv before publishing, and never failover to an alternate when weserv rejects it.

### 4. Jackie Chan — real name shows "Cheng Lung" instead of "Chan Kong-sang"
Bio pipeline order:
1. **Wikidata P1477** (birth name) → rejected because it's Chinese script (line 5540–5550).
2. **Wikidata aliases.en romanized fallback** (lines 5556–5575) picks the **first** multi-word Latin alias that adds a token vs the page label "Jackie Chan". Wikidata lists both `"Cheng Lung"` (Mandarin romanization of his stage name) and `"Chan Kong-sang"` (Cantonese romanization of his birth name) as `aliases.en`. The current `.find(...)` returns whichever appears first — currently "Cheng Lung".
3. **Wikipedia infobox** Born-cell parser (line 5891–5895) correctly extracts `"Chan Kong-sang"` — but it's gated by `if (!out.fullName)`, so it never runs once Wikidata already wrote "Cheng Lung".

## Fix plan

### A. Tighten on-subject matching for multi-token names
In `isOnSubject` (lines 1580–1587):
- If `subjTokens.length >= 2` → require **all** tokens present in the URL (`every`), not just one.
- If `subjTokens.length === 1` → keep current `some` behavior.

This blocks Ricardo Pepi for "Pepi Sonuga" while still allowing single-name subjects (Madonna, Drake, Beyoncé…).

### B. Prefer portrait-style images, demote article/film-still thumbnails
In `searchFeaturedImage`:
- Add a `LOW_QUALITY_HINTS` list of URL path tokens that usually indicate movie stills, news thumbnails, or article hero crops rather than portraits: `sinopsis`, `synopsis`, `review`, `recap`, `trailer`, `behind-the-scenes`, `bts-`, `still-`, `-still-`, `screencap`, `screenshot`, `scene-`, `clip-`, `poster`, `wallpaper`, `meme`, `news/`, `/news-`, `article-`, `thumb`, `thumbnail`.
- A URL that hits a `LOW_QUALITY_HINTS` token is demoted to the same bucket as `groupFallback` (held as last-resort fallback, not chosen as primary).
- Boost Pass A by adding a couple of explicit portrait queries that bias toward press headshots: `"${subject} press photo ${currentYear}"`, `"${subject} interview ${currentYear}"`. (Cheap — same source loop.)

### C. Validate the chosen featured image through the weserv proxy before publishing
Add a small `validateWeservUrl(rawImageUrl)` helper that does a `HEAD` (or `GET` with `Range: bytes=0-0`) on `images.weserv.nl/?url=…` and returns true only on `200` with `content-type: image/*`.

In the publish path where the `<img class="hotlinked-featured ...">` is built (around line 8669 where `_lastAlternates` is read):
1. Validate primary.
2. If it fails, walk `_lastAlternates` and pick the first one that passes.
3. If all fail, fall back to the first un-proxied alternate as an inline `<img>` with `referrerpolicy="no-referrer"`.
4. If nothing passes, skip the featured image entirely (current behavior for empty result).

Log every rejection: `Featured image weserv-rejected: <url> -> trying alternate (<count> left)`.

### D. Fix the Jackie Chan name regression
Two small changes in the bio resolver:

1. **Smarter alias picker** (lines 5556–5575). When multiple Latin aliases qualify, rank them and pick the best:
   - Prefer aliases whose **last token** matches the page label's last token (surname match): `"Chan Kong-sang"` shares "Chan" with "Jackie Chan", `"Cheng Lung"` shares nothing → `"Chan Kong-sang"` wins.
   - Tiebreak: prefer the alias with more tokens.
   - Tiebreak: prefer the longer string.

2. **Let Wikipedia infobox override a Wikidata-alias fullName**. In the infobox Born-cell branch (line 5891), change the guard so the infobox value wins when the current `out.fullName` came from the alias fallback (mark Wikidata-alias-sourced names with a flag like `out.__fullNameSource = 'wikidata-alias'`; if set, the Wikipedia infobox value replaces it). Names from P1477 (real birth name) still win over the infobox.

### E. Build tag + redeploy
Bump `BUILD_TAG` to `v2026-06-03-image-quality-and-name-fix` and let `generate-post` redeploy.

### F. Verification
Republish Jackie Chan, Pepi Sonuga, and Shah Rukh Khan:
- Pepi Sonuga: featured image is the actress, not Ricardo Pepi.
- Jackie Chan: featured image is a portrait/press photo, not a film still; "At a Glance" real name shows **Chan Kong-sang**.
- Shah Rukh Khan: featured image renders (either weserv-validated primary or a working alternate).

Confirm in edge logs:
- `Image rejected: multi-token subject, missing token "sonuga" in url=…`
- `Image rejected: low-quality hint "sinopsis" in url=…`
- `Featured image weserv-rejected: … -> trying alternate (N left)`
- `Bio fullName: alias picker chose "Chan Kong-sang" over "Cheng Lung" (surname match)`
- `Bio fullName: Wikipedia infobox "Chan Kong-sang" overrides Wikidata-alias "Cheng Lung"`

## Out of scope
- No template, At a Glance layout, or prompt rule changes.
- No changes to the yearly-earnings normalizer from the previous turn.
- No changes to bio cascade order; only the alias picker + infobox override priority.
