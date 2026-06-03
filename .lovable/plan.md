## Why the live post is one HTML block

`https://www.cinenetworth.com/coral-mujaes-net-worth/` was generated on 2026-06-03 09:28 UTC. Its stored `content` starts with `<div style="color: #2d3748;">…</div>` — the legacy single-wrapper output emitted by the `else` branch at `supabase/functions/generate-post/index.ts:8750`. The Gutenberg-block emitter (line 8684, `if (currentTemplateType === 'article')`) is in source but was not yet live when Coral ran:

- The most recent `bulk-generate` boot log (18:25 UTC, hours after Coral) still reports `BUILD=v2026-06-02-weserv-proxy-solo-image`, which is the BUILD tag from **before** both the block-emission change and the memory/OOM fixes.
- `generate-post` has no recent logs at all, so its live BUILD can't be confirmed.
- The template itself is correctly typed `article` in the DB, and `bulk-generate` forwards `templateType: template.type`, so when the new build does become live, the `if` branch will match and blocks will be emitted.

The code itself is correct — this is purely a "the new version hasn't taken effect on the deployed function" problem, plus the fact that the broken post is historical output that won't auto-rewrite.

## Plan

### 1. Confirm the new build is actually deployed
- Force a tiny no-op invocation of `generate-post` (e.g. via `supabase--curl_edge_functions` with a minimal payload) and read the boot log line `generate-post BUILD=…`. If it shows `v2026-06-03-oom-guard-and-mem-trim`, the block emitter is live. If it still shows an older tag, the deploy hasn't picked up — bump `BUILD_TAG` once more (e.g. `v2026-06-03-oom-guard-and-mem-trim-r2`) to force the platform to roll a fresh version, then re-check the log.
- Do the same check for `bulk-generate` (its current log line `BUILD=v2026-06-02-weserv-proxy-solo-image` is the smoking gun that the deploy hasn't refreshed).

### 2. Re-generate Coral Mujaes specifically to prove blocks now appear
- Once the new BUILD is confirmed live, trigger a single-topic bulk run (or direct `generate-post` call) for `coral mujaes net worth` using the same Net worth article template (`8ed7e2ac-a903-4693-be7c-9243c9a20fd9`).
- Inspect the resulting `posts.content` in the DB — it should start with `<!-- wp:html -->` / `<!-- wp:paragraph -->` markers, not a single `<div style="color:#2d3748;">` wrapper.
- Re-publish the post (`publish-post`) to push the new block-structured content to WordPress, overwriting the existing post body. The existing WP post ID is reused so the URL stays the same.

### 3. Optional cleanup for older article posts
- Any prior net-worth posts published before the new build took effect have the same single-`<div>` body in the DB. If you want them in proper blocks too, the right move is a small batch script (or a "republish" pass) that re-generates the article content for posts whose `template_id = 8ed7e2ac…` and whose stored `content` does not start with `<!-- wp:`. Only do this if you actually want to refresh those — it costs another generation round per post. No template, prompt, layout, or design changes; only the wrapping changes.

## Out of scope
- No prompt, layout, design, font, color, or section-order changes.
- No changes to the bio cascade, image hot-link / weserv pipeline, Searlo throttle, or OOM guard from the previous turn.
- No retroactive rewrite of posts that aren't `article`-template.

## Verification
- `generate-post` boot log shows `BUILD=v2026-06-03-oom-guard-and-mem-trim` (or the `-r2` bump).
- `bulk-generate` boot log shows the same.
- New Coral run produces `posts.content` beginning with `<!-- wp:html -->` and containing multiple `<!-- wp:paragraph -->` / `<!-- wp:heading -->` markers between intro, at-a-glance, profiles, body, and FAQ sections.
- Live WP post after re-publish renders identical visuals but in the Gutenberg editor shows individual paragraph/heading blocks instead of one Classic/HTML block.
