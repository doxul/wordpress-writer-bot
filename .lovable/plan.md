## Findings

### 1) Featured image still missing on the public page

Pulled the raw + rendered content of the 5 posts (120725, 120727, 120729, 120730, 120732) directly from the WordPress REST API as the configured user.

- Every post is saved with **`status: private`** (these are skip-topic outputs). That alone is why the public URLs 301 to the homepage for logged-out visitors — but that is intended.
- The raw `<img>` we sent contained `class="hotlinked-featured skip-lazy no-lazyload"` plus `loading="eager" fetchpriority="high" decoding="async" data-skip-lazy="1" data-no-lazy="1"`. WordPress's `wp_kses_post` filter (the user we publish as does not have `unfiltered_html`) **stripped every one of those attributes** and even truncated the class list down to `hotlinked-featured` on save.
- The rendered output is therefore a plain `<img class="hotlinked-featured" src="…" …>`, which the site's lazy-load plugin then replaces with a transparent SVG placeholder on the frontend — same root cause as before. Our previous skip-lazy fix never reached the browser because WP threw the attributes away before the plugin ever saw them.
- All five image URLs (Indian Express, lisimg, alamy, wallpapersden) return HTTP 200 with no referer check, so the source is fine.

### 2) Jackie Chan "Full Name" row says "Jackie Chan"

The bio cascade does read Wikidata **P1477 (birth name)**, but P1477 for Jackie Chan is `"陳港生"` (Chinese script). The existing guard at `generate-post/index.ts` lines 5450–5459 correctly rejects non-Latin P1477 and falls back to the Wikipedia page label `"Jackie Chan"`. The romanized birth name `"Chan Kong-sang"` is present in the Wikipedia body but never harvested into `fullName`.

## Fix plan — edge functions only, no template/frontend/DB changes

### Fix A — bypass WordPress kses + lazy-load for the featured image

Replace the bare `<img>` injection with markup that survives `wp_kses_post` and is invisible to lazy-load plugins. Two layers:

1. **Wrap the image in `<noscript>`** as the always-visible fallback. `<noscript>` content is left alone by every WP lazy-load plugin (a3, WP Rocket, Smush, Optimole, Jetpack) and kses preserves `<noscript>` + a basic `<img>` inside it.
2. **Use a CSS background div as the primary visual**, since lazy-load plugins only target `<img>` tags. The div carries `class="hotlinked-featured"` (kses-safe) and a `style="background-image:url(…); …"` (kses passes the `style` attribute through `safecss_filter_attr`, which already allows `background-image`).

Concretely, the three injection sites in `supabase/functions/bulk-generate/index.ts` (lines 381, 829, 1065) and the one in `supabase/functions/publish-post/index.ts` (line ~170) all build a single `imgTag` string today. Replace that string with:

```html
<div class="hotlinked-featured" role="img" aria-label="…alt…"
     style="width:100%;aspect-ratio:16/9;background-image:url('…src…');background-size:cover;background-position:center;margin-bottom:1rem;"></div>
<noscript><img src="…src…" alt="…alt…" class="hotlinked-featured" style="width:100%;height:auto;display:block;margin-bottom:1rem;" /></noscript>
```

Notes:
- `class`, `style`, `role`, `aria-label` on `<div>` and `class`, `style`, `src`, `alt` on `<img>` are all in WP's default kses whitelist, so nothing gets stripped this time.
- `aspect-ratio: 16/9` keeps a stable box even before the image loads.
- The leading-image stripper regex (`/^\s*<img\b[^>]*>\s*/i`) must be extended to also strip a leading `<div class="hotlinked-featured" …></div>` and a following `<noscript>…</noscript>` so re-publishes stay idempotent.
- Update the `BUILD_TAG` strings in both edge functions so we can verify the new code is the one running.

### Fix B — romanized birth name for the At-a-Glance "Full Name" row

In `supabase/functions/generate-post/index.ts`, immediately after the existing P1477 block (around lines 5450–5459) and again at the end of the cascade merge (around line 6402, where we already guard `fullName` for non-Latin), add a **romanized birth-name harvester**:

1. **Wikidata P1477 monolingual text**: P1477 values can carry a `language` qualifier. When the main snak's language is non-Latin (zh, ja, ko, ar, hi, ru, etc.), look at the same claim's `qualifiers.P1813` (short name) and aliases on the entity for a Latin variant. Many entities (including Q23437 / Jackie Chan) store the romanized form as an English alias such as `"Chan Kong-sang"`.
2. **Wikipedia plaintext fallback** (already fetched as `wikipediaPlaintext`): scan the first 1500 chars for one of:
   - `"born <Name> on …"`,
   - `"born <Name>,"`,
   - `"<Page Label> (born <Name>;"`,
   - `"<Page Label> (born <Name> on …)"`.
   Accept the captured `<Name>` only if it (a) is Latin-script, (b) is at least two tokens, (c) contains at least one token that is **not** in the page label (so we promote "Chan Kong-sang" over just re-capturing "Jackie Chan").
3. Apply the harvested romanized name to `out.fullName` (and the final `merged.fullName`) whenever the current `fullName` is missing, equals the page label, or was set from a non-Latin P1477. Leave the existing non-Latin guard untouched.

Result: Jackie Chan's table prints `Full Name: Chan Kong-sang`; subjects whose Wikipedia article uses only the stage name keep the page label as today.

## Out of scope

- No template HTML/CSS changes, no frontend changes, no DB migrations, no retroactive updates of the five already-published posts (user can republish them after deploy).
- No change to skip-topic → private behavior, image search order, bio cascade order, net-worth extraction, or birthplace enrichment.