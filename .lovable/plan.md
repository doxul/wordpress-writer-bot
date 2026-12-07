# Websites pages for Creator Connections featured picks

## Goal
Replace the "Top-performing posts" pop-up with full pages: a Websites list page, then one page per website holding its own uploads, scans, featured-pick updates and history.

## What the user will see
1. In Creator Connections, the "Top-performing posts" button becomes **Websites**.
2. Clicking it opens a **Websites page** (not a pop-up): every connected site shown as a small button in rows, each with a count of saved posts (e.g. "browens gifts · 84").
3. Clicking a site opens that **site's own page** (not a pop-up) with:
   - Paste post URLs / Choose CSV file (slugs are completed with this site's address automatically; no site dropdown needed).
   - Scan uploaded posts, then Add featured pick, with the existing select-all, retry and restore controls.
   - Backups & update history for **this site only**, shown right on the page, paged, with Copy URL / Restore.
4. Back links return to the Websites page and to Creator Connections. Pages have their own addresses, so reloading keeps you on the same site.

## History
The database already holds all 84 Browens Gifts posts (all "applied"). They are saved per website already, so they will appear on the Browens Gifts page automatically; nothing is deleted or rewritten. First step: confirm in the browser why the current history list looks empty to the user (session or loading issue) and fix it so the Browens page lists all 84.

## Technical details
- Add routes in `src/App.tsx`: `/creator/websites` and `/creator/websites/:siteId` (invalid id renders a not-found message).
- New pages `src/pages/CreatorWebsites.tsx` and `src/pages/CreatorWebsite.tsx`; move the dialog body of `CreatorTrafficInsertions.tsx` into a page-level component taking a fixed `siteId`.
- Filter all `creator_post_insertions` reads (history page, select-all status loader) by `site_id`; query keys include `siteId`.
- `CreatorConnections.tsx`: button renamed to Websites, navigates instead of opening the dialog.
- No schema change and no change to the `creator-insert` function or the insertion logic.
- Update `creatorInsertionSelection` tests for the per-site filter; verify in the browser that the Browens page shows 84 rows on desktop and mobile.
