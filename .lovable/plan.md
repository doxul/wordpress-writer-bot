# Merge duplicate posts into their best-performing version

Every group in the 25,075-row report gets one winner — the version with the most views in the uploaded 90-day analytics. All other posts in that group are redirected to the winner with a permanent 301 and set to private on WordPress. Nothing is deleted.

## How the winner is picked

1. Most views in the analytics file (visitors used as a second measure).
2. If tied — including groups where everything is zero — the shortest, cleanest URL wins, preferring published posts over scheduled, pending or draft ones.
3. Groups with only one post are skipped.

Derivative keywords (relatives, estate/inheritance/charity) are already excluded from groups, so they are never redirected.

## What happens on WordPress

For each losing post:

- Its status becomes `private`, so it disappears from the site but is fully recoverable.
- Its old address gets a permanent 301 to the winner's address.

The redirects themselves are delivered as a file you import into the Redirection plugin, in the format that page accepts:

```text
source,target,regex,code
/aamir-khan-actor-networth/,/aamir-khan-actor-net-worth/,0,301
```

One combined file is produced per run, so you drag one file into Redirection's import box and every rule appears at once. Scheduled, pending and draft posts are included — they are made private and their address is redirected too, so nothing points at an empty page later.

## Running it

A new **Merge duplicates** button appears in the CineNetWorth settings card, next to the name audit.

1. You load the same analytics CSV you already use for the report.
2. **Test 20 groups** — the first 20 groups are processed, you get the redirect file and a results CSV, and you verify on the site.
3. **Run the rest** — the remaining groups are processed in batches of 100 posts with a pause between batches, so the site never gets hammered. Progress, batch number and pause state are shown live, and it can be paused and resumed like the audits.

## The results file

Same rows as the report, plus:

- Group Winner URL
- Redirect Status — `winner`, `redirected`, `already private`, `skipped (single post)` or a short failure reason
- Redirect Applied At
- Redirect Rule (the exact source → target line)

## Technical notes

- Migration: `post_merge_jobs` (site_id, status, stage, mode `test`/`full`, batch_size, total_groups, total_posts, processed_posts, redirected_count, failed_count, cursor, lease/heartbeat fields, error) and `post_merge_actions` (job_id, group_key, slug, wp_post_id, winner_slug, winner_url, role, action, http_status, error, applied_at). Grants for `authenticated` + `service_role`, RLS matching the audit tables.
- New edge function `post-merge`: reads groups from `name_audit_findings` for the latest audit job of the site, receives the per-slug view counts from the browser (uploaded analytics file) on start and stores them on the action rows, picks winners with the rules above, then per batch of 100 calls `POST /wp-json/wp/v2/posts/<id>` with `{status:'private'}` using the site's stored application password, marks each action done, sleeps between batches, and re-invokes itself with a lease/heartbeat exactly like `name-audit` so it survives the 50s limit and a closed tab.
- Winner posts are never touched. Posts already `private` are recorded as `already private` and still get a redirect rule.
- `NameAuditButton.tsx` area gains a sibling `MergeDuplicatesButton.tsx` with live progress, pause/resume, auto-restart, and two downloads: the Redirection import file and the results CSV (built from `post_merge_actions` joined to the findings and traffic, same filtering as the current report).
- No changes to generation, prompts, templates or the audit logic.
