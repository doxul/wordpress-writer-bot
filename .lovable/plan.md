# Add traffic numbers to the name-audit CSV

Goal: every row in the downloadable name-audit report also shows how much traffic that post gets, from Independent Analytics on the WordPress site and from Google Analytics, for the last 90 days.

## What you will see

The CSV gains these columns per post:

- Views (Independent Analytics, 90d)
- Visitors (Independent Analytics, 90d)
- Views (Google Analytics, 90d)
- Traffic Source Note — blank normally, or a short note when a number could not be read (for example "post not tracked" or "analytics unavailable")

Rows keep their existing columns and the existing noise filtering. Posts with no traffic show 0 rather than an empty cell, so you can sort the file by views and decide which duplicates to keep.

A small line in the report panel will say when traffic data was last fetched.

## How the traffic is collected

1. Independent Analytics: a new backend step asks the WordPress site for per-post view and visitor counts for the last 90 days, page by page, and stores them per post so the CSV builds instantly. If the plugin does not expose an endpoint on your site (the free version may not), the step falls back to reading the plugin's own report data via the site's REST root; if neither is reachable, the plan stops at that point and reports it instead of guessing numbers.
2. Google Analytics: connected through the Google Analytics connector, then queried for page views by page path over the last 90 days. Paths are matched to posts by slug, with the post ID as a fallback for `?p=` style URLs.
3. Both sets are merged into one traffic table keyed by post ID/slug, refreshed on demand from a "Refresh traffic" action next to the CSV button.

## Technical notes

- New table `post_traffic_stats` (site_id, wp_post_id, slug, ia_views, ia_visitors, ga_views, window_days, fetched_at) with grants and RLS matching the existing audit tables.
- New edge function `post-traffic-sync`: paginates Independent Analytics via the WordPress connector/REST credentials already stored for the site, resolves the plugin's REST namespace by first reading `/wp-json` and picking the analytics namespace, and upserts rows in batches with a lease so it can resume like the audit worker.
- Google Analytics: Data API access is not part of the frontend GA connector, so the sync uses a Google Analytics connection through the connector gateway; if that connection cannot be established, GA columns are filled with a note and the Independent Analytics numbers still ship.
- `NameAuditButton.tsx`: joins traffic rows by `wp_post_id`/`slug` when building the CSV, adds the four columns, and adds the "Refresh traffic" action plus a last-fetched line. No change to audit logic or findings.

## Order of work

1. Probe the WordPress site's REST root to confirm the Independent Analytics endpoint shape.
2. Create the traffic table.
3. Build and deploy `post-traffic-sync` for Independent Analytics.
4. Connect Google Analytics and add its 90-day page-view query.
5. Wire the columns and refresh action into the report panel, then run one full sync and verify a few known posts.
