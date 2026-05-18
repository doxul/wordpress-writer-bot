## Goal
Stop the Bulk Generate page from slowing down when a site has many topics. Render only 10 topics at a time with pagination controls.

## Scope
Frontend only — `src/components/bulk/BulkGenerator.tsx`. No backend, no template/prompt changes, no business logic changes. "Select All / Deselect All" continues to operate on the full topic list (not just visible page), so users keep current behavior.

## Changes

1. Add pagination state to `BulkGenerator`:
   - `const [topicsPage, setTopicsPage] = useState(0);`
   - `const TOPICS_PER_PAGE = 10;`

2. Reset `topicsPage` to 0 whenever `selectedSiteId` changes (so switching sites starts at page 1).

3. Derive `paginatedTopicStatuses` from `topicStatuses` using `slice(page*10, page*10+10)`, plus `totalPages = Math.ceil(topicStatuses.length / 10)`.

4. In the topic-list render block (currently maps over all `topicStatuses`):
   - Map over `paginatedTopicStatuses` instead.
   - Keep the index number reflecting the absolute position (`page * 10 + index + 1`).
   - Remove the per-row `animationDelay` (it amplified slowness on large lists); keep the simple fade-in class.

5. Add a compact pagination bar above or below the scroll area, only shown when `totalPages > 1`:
   - "Showing X–Y of N"
   - Prev / Next buttons (ChevronLeft/ChevronRight, already imported elsewhere — add to the lucide import)
   - "Page A of B"
   - Match the styling used in `src/components/topics/Topics.tsx` for visual consistency.

6. Keep "Select All / Deselect All" affecting the entire `topicStatuses` array (current behavior). Add a small helper line "Selection applies to all topics, not just this page." under the buttons so behavior is clear.

7. The `ScrollArea` height can stay; with only 10 items it will not scroll, which is the intended speedup.

## Out of scope
- Backend queries (topics are already loaded into the store; this is purely a render optimization).
- Changing how topics are fetched or stored.
- Any template, prompt, or generation-pipeline change.

## Expected outcome
Selecting a site with hundreds of topics renders instantly because only 10 DOM rows are mounted at a time. Pagination lets the user navigate the rest. Bulk start behavior is unchanged.
