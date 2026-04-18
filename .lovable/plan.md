

## Add "Profiles" social media section under "At a Glance" table

### Where (Net Worth template only)
`supabase/functions/generate-post/index.ts` — the article/net-worth path, immediately after the At-a-Glance table block (after line 1894, before `fullContent += articleContent`).

### Data fetching (same Perplexity pipeline as bio)
1. Add a 6th query to `bioQueries` (line 1594-1600):
   - `${bioSearchName} official Instagram Facebook Twitter X YouTube TikTok account profile username`
2. Extend `bioData` type and the extraction prompt (lines 1624 + 1626-1656) to also return:
   - `instagram`, `facebook`, `twitter`, `youtube`, `tiktok` — each as the **full profile URL** if found, otherwise `"Unknown"`.
   - Prompt rule: only return URLs explicitly present in the evidence (e.g. `https://instagram.com/username`). Do not guess usernames.
3. Add `sanitizeBioField` calls for the 5 new fields (line 1785-1794).
4. Light regex fallback on `cleanedSnippets` for each platform (e.g. `instagram\.com/[A-Za-z0-9_.]+`, `facebook\.com/[A-Za-z0-9.]+`, `(?:twitter|x)\.com/[A-Za-z0-9_]+`, `youtube\.com/(?:@|c/|channel/|user/)[A-Za-z0-9_-]+`, `tiktok\.com/@[A-Za-z0-9_.]+`) — assign to `bioData.<field>` only if still Unknown.

### Rendering (matches screenshot)
After the At-a-Glance `</div>`, append a Profiles card using the same theme color, border, and rounded styling as At-a-Glance:

```text
┌─────────────────────────────────────────┐
│  Profiles                               │
│  ──────────────────────────────────     │
│   [IG]   [FB]   [X]   [YT]   [TT]       │
│  Inst…  Faceb… X…   YouT…  TikTok       │
└─────────────────────────────────────────┘
```

- Header: "Profiles" styled like the "at a Glance" header (theme color bar).
- Body: flex row of icon + label, each wrapped in `<a target="_blank" rel="noopener nofollow">`.
- Use **inline SVG icons** (Instagram, Facebook, X/Twitter, YouTube, TikTok) so no external assets/fonts are needed — colored circular backgrounds matching each brand (gradient for IG, blue for FB, black for X, red for YT, black for TT) like the screenshot.
- Only render platforms whose URL is NOT `Unknown`. If **all five are Unknown**, skip the entire Profiles block (don't render an empty card).
- Mobile: `flex-wrap: wrap; gap: 16px;` so icons wrap nicely on small viewports.

### Out of scope
- No changes to listicle, recipe, or infolist templates.
- No new search providers — reuses the existing Perplexity bio-search pipeline (one extra query, one extraction).
- No layout/color changes to the existing At-a-Glance table.

### Files modified
- `supabase/functions/generate-post/index.ts` (single file)

