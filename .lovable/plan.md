## Why heights showed "Unknown"

Shahrukh Khan and Tom Cruise both have widely published heights, but the At a Glance table shows "Unknown". Tracing the bio cascade in `supabase/functions/generate-post/index.ts`:

1. **Google Knowledge Panel** is frequently blocked from the edge runtime ("sorry/unusual traffic" page), so it returns null.
2. **Wikipedia parser** strips all HTML tags before applying its height regex. Wikipedia infoboxes typically render height as `5 ft 8 in (1.73 m)` or `1.73 m (5 ft 8 in)`. The current regex only matches:
   - `5'8"` (feet+apostrophe+inches+quote)
   - `173 cm`
   - `1.73 m`
   It does **not** match `5 ft 8 in`, which is the most common Wikipedia format. So Wikipedia silently fails to extract height.
3. **DDG zero-click snippets** for celebrity queries rarely include height for big names — they focus on net worth/career.
4. **Mistral snippet fallback** is instructed "snippets only — no training memory", so it correctly returns `Unknown` when no source surfaced a height.
5. **Height regex fallback** over all snippets has the same gap (no `X ft Y in` pattern).

End result: every source either misses or is blocked → `bioData.height = 'Unknown'`.

## Plan

Make height extraction tolerant of the most common real-world formats, without weakening the snippets-only rule for spouse/children/parents.

### 1. Broaden the height regex patterns

Add patterns for:
- `5 ft 8 in`, `5 feet 8 inches`, `5 ft 8` (no inches unit)
- `5-ft-8`, `5 ft-8 in`
- `1,73 m` (already partially handled — keep)
- Standalone `5'8` without trailing quote (already partially handled — keep)

Apply the broader pattern set in three places:
- `normalizeHeight()` input parsing (line ~4388)
- Wikipedia height regex (line ~4815)
- Snippet fallback height patterns (line ~6332)

Centralize into a single `extractHeight(text)` helper that returns the normalized `X'Y" (Z cm)` string or null, then call it from all three sites. This avoids drift.

### 2. Add a final AI-name-based height lookup (snippet-validated)

If `bioData.height === 'Unknown'` after all snippet sources, run one extra targeted DDG query: `"{name}" height feet inches site:wikipedia.org OR site:imdb.com OR site:famousbirthdays.com`, then re-run `extractHeight()` over those snippets only. Still snippet-grounded (no training-memory leakage), but with a focused query that surfaces height for well-known people.

### 3. Logging

Log which source produced the final height value, and when each source rejected the input, to make future debugging straightforward:
- `Bio height: source=wikipedia value="5'8\" (173 cm)"`
- `Bio height: wikipedia matched no pattern, raw snippet="..."`

### 4. Verify

After deploy, regenerate the SRK and Tom Cruise posts and confirm the At a Glance table shows their heights (~5'8" / ~5'7"). No other bio fields, locks, or templates are touched.

### Files

- `supabase/functions/generate-post/index.ts` — only file modified.

### What this does NOT change

- No template layout or prompt changes.
- No change to spouse/children/parents snippet-only rule.
- No change to other bio fields' validation (date of birth, children=0 normalization, etc. — already fixed previously).
