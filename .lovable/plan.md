# Show cinenetworth on Topics tab + filter remaining vs. wp_slug_cache

## Goals

1. Topics tab must always show every connected site as a button (with a count badge), even for sites whose topics aren't in the loaded preview slice — so cinenetworth (48,285 topics) appears.
2. The badge for each site shows **remaining** topics = `topics for site` minus `topics whose slugified name already exists in wp_slug_cache for that site`.
3. Bulk-add for a site automatically filters out lines whose slug already exists in `wp_slug_cache`, and the toast / skipped panel reports `added / skipped / total`.
4. One-click action per site to dedupe **existing** topics against `wp_slug_cache` (deletes matched rows). This is what trims the 48,285 cinenetworth topics down to the real remaining set.

Scope: Topics tab UI + a new SQL helper + bulk-add flow. No changes to generator, recipe template, or any locked templates/prompts.

## Current state (verified)

- cinenetworth: site `b845ee0b-...`, **48,285** topics, **86,046** rows in `wp_slug_cache`, **5,751** posts.
- Site doesn't appear on Topics tab because `useCloudSync` loads only the first 2,000 topics ordered by `sort_order ASC`, and the freshly bulk-inserted cinenetworth topics have the highest `sort_order` so they fall outside the slice. Site buttons are derived from in-memory `topicsBySite`, so cinenetworth has no group/button.
- Bulk-add (`Topics.tsx → handleBulkAddTopics`) currently inserts every line — duplicate check against WordPress is disabled, and there's no check against `wp_slug_cache` either.

## Implementation

### 1. Postgres helper for "remaining" counts

Add a SECURITY DEFINER function that returns remaining counts per site using the exact same slugify rules as `bulk-generate` (`lower → strip apostrophes/curly quotes → [^a-z0-9]+ → '-' → trim '-'`):

```text
CREATE FUNCTION public.get_remaining_topic_counts()
RETURNS TABLE(site_id uuid, total bigint, remaining bigint)
```

Body computes the slug inline with `regexp_replace(..., 'g')` and `LEFT JOIN wp_slug_cache` on `(site_id, slug)`. Grant `EXECUTE` to `authenticated`.

Also add a companion function `delete_topics_matching_slug_cache(p_site_id uuid) RETURNS integer` that deletes topics for that site whose slug exists in `wp_slug_cache` and returns the deleted count.

### 2. Loader changes (`src/hooks/useCloudSync.ts`)

- Keep the 2,000-row preview slice but change the order to `sort_order DESC` so the most-recently added topics show first.
- Replace the per-site head-count queries with a single call to `supabase.rpc('get_remaining_topic_counts')`.
- Store two maps in `appStore`: `topicCountsBySite` (total) and `remainingTopicCountsBySite` (after slug-cache subtraction). Also keep `topicCountTotal` summed from totals.

### 3. Topics tab (`src/components/topics/Topics.tsx`)

- Build the site list from `wordpressConfig.sites` (plus `'unassigned'` if needed), not from `Object.entries(topicsBySite)`. This guarantees cinenetworth always renders.
- Badge format per site button: `"<remaining> / <total>"` using the two new maps. Header total uses the sum of `remaining`.
- Add a "Match & remove published" button per site group → calls a new store action `dedupeAgainstSlugCache(siteId)` → invokes `supabase.rpc('delete_topics_matching_slug_cache', { p_site_id: siteId })`, then reloads counts, drops deleted IDs from `topics` in memory, and toasts `Removed N already-published topics`.
- If a site has remaining topics but none in the preview slice, show a "Load topics for this site" button that fetches the first 100 directly (`select * .eq('site_id', siteId).order('sort_order', { ascending: false }).range(...)`) and merges into the store. Existing per-site pagination handles the rest.

### 4. Bulk add filter (`handleBulkAddTopics`)

Before inserting:
- Slugify every input line with the same rules as `bulk-generate.slugify` (centralize in `src/lib/slugify.ts` so client and edge use identical logic — match the existing behavior, do not change it).
- `supabase.from('wp_slug_cache').select('slug').eq('site_id', bulkSiteId).in('slug', slugs)`.
- Partition input into `toAdd` and `skipped`. Insert `toAdd` via existing `addTopicsBulk`. Populate `skippedTopics` panel with the skipped entries (showing the matched slug as the "existing post").
- Toast: `Added X, skipped Y already published, total Z`.

### 5. Validation

- Open Topics tab → cinenetworth button visible with `remaining / 48,285` (remaining drops after step below).
- Click "Match & remove published" on cinenetworth → DB deletes topics whose slug is in `wp_slug_cache`, count badge updates to the true remaining set, toast confirms how many were removed.
- Paste a small list including some already-published titles into Bulk Add for cinenetworth → only new ones are inserted, skipped ones appear in the panel, toast shows the split.
- Header total reflects remaining across all sites.
- No regressions on other sites; generator, recipe/listicle/article/joke/fashion templates untouched.
