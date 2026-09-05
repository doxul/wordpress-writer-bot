# Move navigation to a compact top icon bar

Replace the left panel with a single slim bar across the top, so every page uses the full width of the window.

## What changes

- The left panel (logo "WP Publisher", the eight tabs, and the "Total Posts" box) is removed.
- A single top bar holds, left to right:
  - the small lightning mark plus "WP Publisher"
  - eight small icon buttons for Dashboard, All Posts, New Post, Bulk Create, Topics, Templates, History, Settings — icon only, with the name appearing on hover, and the current one highlighted
  - the All Posts button keeps its small count badge
  - on the right: the site-connection pill, signed-in email, notifications and log out (as today)
- The current page title/subtitle strip goes away; the bar is the only chrome, about 56px tall.
- The "Total Posts / published / scheduled" summary from the old panel moves to the top of the Dashboard page so nothing is lost.
- Pages then render full width with normal page padding.
- On narrow screens the icon row stays on one line and scrolls sideways if needed.

## Technical notes

- `src/components/layout/Sidebar.tsx` → replaced by `TopNav.tsx` with the same `navItems` array and `useAppStore` `activeTab` / `setActiveTab` wiring; icons at `w-4 h-4` in `h-9 w-9` buttons, tooltips via shadcn `Tooltip`.
- `src/components/layout/Header.tsx` merged into `TopNav` (status pill, email, bell, logout kept verbatim); `tabTitles` removed.
- `src/pages/Index.tsx` becomes a column layout: `<TopNav />` then `<main className="flex-1 overflow-auto p-6">`.
- Post-count summary card added to `src/components/dashboard/Dashboard.tsx` using existing `postCounts`.
- Only presentation changes; no store, data or backend changes.
