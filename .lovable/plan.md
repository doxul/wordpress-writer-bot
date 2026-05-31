Show real topic counts everywhere without loading all 8000+ topic rows into memory.

**Approach:**

1. **`src/hooks/useCloudSync.ts`** — keep loading topics but cap at a small slice (e.g. 200 most recent) just to populate the in-memory list used for editing/dropdown previews. Add a parallel `head: true` count query per site to get exact totals.

2. **New store fields in `src/stores/appStore.ts`:**
   - `topicCountTotal: number` — global total topics count
   - `topicCountsBySite: Record<string, number>` — site_id → exact topic count
   - setters for both

3. **In `useCloudSync.ts`** load these in parallel with the topics slice:
   ```ts
   // Total count (head only, no rows transferred)
   supabase.from('topics').select('id', { count: 'exact', head: true })
   // Per-site counts via a grouped query — use a single fetch with group by site_id
   // Postgres-supported via .select('site_id') is not aggregated by PostgREST,
   // so do N parallel head-count queries, one per site (small N = number of WP sites)
   ```
   Since the user only has a handful of WordPress sites (not thousands), running one `count: 'exact', head: true` per site in `Promise.all` is fast and returns no row data.

4. **Display the real numbers in the UI:**
   - **Bulk Generator** (`src/components/bulk/BulkGenerator.tsx`): next to the website dropdown / selected-website label, show `"{topicCountsBySite[siteId] ?? 0} topics"` instead of relying on the loaded `topics.length`. The selectable list inside the card already uses `filteredTopics` from the loaded slice — that stays for selecting, but show the **total** count as a separate badge so the user knows the true number.
   - **Topics tab** (`src/components/topics/Topics.tsx`): show per-site topic count badges sourced from `topicCountsBySite`. Leave the editable list as-is (it operates on what's loaded).
   - **Dashboard / Sidebar**: if topic totals are shown anywhere, swap to `topicCountTotal`.

**What this does NOT change:**
- Topic ordering, keyword order, or any generation logic
- WordPress site sorting (already A-Z)
- Posts loading (already optimized)
- Templates, prompts, edge functions

**Trade-off the user accepted:** Only ~200 topics are kept in browser memory for instant operations. The displayed counts everywhere reflect the true database totals.