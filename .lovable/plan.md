

## Add History Tab for Bulk Generation Jobs

### What it does
A new "History" tab in the sidebar that shows all bulk generation jobs in a list view with their status (completed, failed, pending, processing), timestamps, topic counts, and success/failure/skip breakdowns.

### Changes

1. **`src/components/layout/Sidebar.tsx`** — Add a "History" nav item with a `History` (clock) icon between Templates and Settings.

2. **`src/components/history/BulkJobHistory.tsx`** (new file) — Main component that:
   - Fetches all rows from `bulk_generation_jobs` ordered by `created_at` desc
   - Displays each job as a card/row showing:
     - Status badge (color-coded: green=completed, red=failed, yellow=processing, gray=pending, orange=cancelled)
     - Created date/time
     - Template name (join with `content_templates`)
     - WordPress site name (join with `wordpress_sites`)
     - AI model used
     - Progress: `current_index / total_count`
     - Breakdown: published count (from `completed_posts`), skipped count (topics with `skipped: true` in completed_posts), failed count (from `failed_posts`)
     - Error message if failed
   - Uses existing Card, Badge, Table components

3. **`src/pages/Index.tsx`** — Add `case 'history'` rendering `<BulkJobHistory />`.

### Data
No database changes needed. All data exists in `bulk_generation_jobs` table. Will parse `completed_posts` and `failed_posts` JSONB fields client-side to compute published/skipped/failed counts.

