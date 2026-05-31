# Why the app is slow (and why animations aren't the cause)

I checked the codebase and the database before answering. The animations in this app are extremely lightweight — just a few CSS `fade-in` keyframes, `transition-colors`, and a `backdrop-blur` on the header. Removing them would make the app feel cheaper but would not measurably change performance.

The real cause of slowness is data volume:

- **`posts` table: 106,912 rows**
- **`topics` table: 8,227 rows**
- On every login, `src/hooks/useCloudSync.ts` paginates through **all** posts (1000 at a time → ~107 sequential round-trips) and **all** topics, then dumps them into a single Zustand store in memory.
- `src/components/posts/AllPosts.tsx` then filters/sorts/renders the entire list in the DOM with no virtualization. `Dashboard.tsx` and `Sidebar.tsx` also do `posts.filter(...)` over the full array on every render.

So the slowness is: huge network payload on startup + huge JS array in memory + tens of thousands of DOM nodes. Animations are not the bottleneck.

# Proposed plan

Skip the animation rollback. Fix the actual cause in two phases.

## Phase 1 — Stop loading all posts on startup (biggest win)

Change `useCloudSync.ts` so it loads only what the UI needs immediately:

1. Load only the **most recent 200 posts** initially (single query, no pagination loop).
2. Load aggregate **counts by status** via a lightweight `select('status', { count: 'exact', head: true })` for dashboard/sidebar badges, instead of counting in JS.
3. Keep topics + templates + sites loading as-is (topics are 8k, still acceptable, but we'll paginate lazily if needed in Phase 2).
4. Update `Dashboard.tsx` and `Sidebar.tsx` to read those counts from the store instead of `posts.filter(...).length`.

This alone should make login/first-paint go from many seconds to near-instant.

## Phase 2 — Server-side search/filter + virtualized list in All Posts

`AllPosts.tsx` currently filters 107k posts in JS on every keystroke.

1. Move search + status filter to a Supabase query (`ilike` on title, `eq` on status, `range` for pagination, `order by created_at desc`).
2. Add a simple "Load more" button or infinite scroll (page size 50).
3. Optional: add `react-window` for virtualization if the user wants to scroll through hundreds of rows smoothly.

## Phase 3 — Optional, only if still slow after 1 & 2

- Memoize the heavier `posts.filter(...).sort(...)` derivations with `useMemo`.
- Add a DB index on `posts(status, created_at desc)` if status-filtered queries feel slow.
- Leave animations exactly as they are.

# What I will NOT change

- Templates, recipe card output, generate-post / publish-post edge functions, AI prompts, image handling — all untouched.
- The visual design (gradients, glow, fade-ins) — untouched. They are not the problem.

# Files that will change

- `src/hooks/useCloudSync.ts` — limit initial post load, fetch status counts
- `src/stores/appStore.ts` — add `postCounts` state + setter, add `appendPosts` for pagination
- `src/components/dashboard/Dashboard.tsx` — read counts from store
- `src/components/layout/Sidebar.tsx` — read counts from store
- `src/components/posts/AllPosts.tsx` — server-side search/filter + paginated fetch

# Quick answer to your question

Decreasing animations will not speed this app up — the bottleneck is loading 100k+ posts into memory on every session. Want me to proceed with Phase 1 first (the biggest win, smallest change), or do Phase 1 + 2 together?
