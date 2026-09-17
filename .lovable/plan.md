# Shrink the database: clear scan leftovers and stop storing published article text

Two parts: a one-time cleanup now, and an ongoing rule so the database stops growing with every bulk run.

## Part 1 — Clear the leftover name-scan working data

The big scan is finished. These are its temporary working tables:

| What | Size | Keep? |
|---|---|---|
| Scan slug list (one row per page) | 332 MB | Delete |
| Scan name list | 241 MB | Delete |
| Scan comparison pool | 204 MB | Delete |
| Older synced page list rows | 40 MB | Keep (used for duplicate checks in bulk runs) |
| Scan findings (your report) | 127 MB | Keep for now |

Deleting the first three frees about **775 MB**. Your colour-coded report file is already saved outside the database, so nothing in it is lost. The findings table stays until you say you are done reviewing.

## Part 2 — Stop keeping the text of published articles

113,028 published articles hold about 2.4 GB of text (978 MB as stored). Every one of them already lives on WordPress and has its WordPress ID recorded here, so the text here is a duplicate copy.

Rule to apply:
- For any article whose status is `published` **and** which has a confirmed WordPress ID, clear the stored body text and excerpt. Title, keywords, status, dates, WordPress ID, provider/model, cost and token figures all stay — so history, reporting and duplicate checks keep working.
- Scheduled, ready, draft and errored articles keep their text (they don't exist on WordPress yet, or failed).
- Apply this once to the existing backlog, then automatically to each article after it is successfully published, so the database no longer grows.

Expected saving: roughly **900 MB** freed, and future bulk runs stop adding article text.

## What you lose (worth knowing before you approve)

- The in-app preview of an already-published article will be empty — you'd read it on WordPress instead.
- The repair tools (paragraph spacing, block conversion, empty-listicle repair, republish) currently read the stored copy. After this change they must pull the article from WordPress first. I'll update them to do that, so they keep working.
- If a WordPress post is ever deleted there, the text is gone from both places. WordPress is the single source of truth from then on.

## Note on cost

This shrinks **storage**, not the always-on server charge you asked about earlier — the 19.8 credits are compute. Storage savings show up as lower disk usage and a healthier database; the server size is a separate decision.

## Technical detail

1. `DELETE` all rows from `name_audit_slug_keys`, `name_audit_names`, `name_audit_key_pool` (no schema change), then `VACUUM FULL` those tables so the disk space is actually returned.
2. Backfill in batches: `UPDATE posts SET content = NULL, excerpt = NULL WHERE status = 'published' AND wordpress_post_id IS NOT NULL AND content IS NOT NULL` — chunked by `created_at` to avoid long locks, then `VACUUM FULL public.posts`.
3. Ongoing: in `publish-post` and the publish path inside `bulk-generate`, null out `content`/`excerpt` in the same update that sets `status='published'` and `wordpress_post_id`.
4. Update `repair-post-paragraphs`, `repair-empty-listicles`, `blockify-posts`, and `republish-posts` to fetch the body from the WordPress REST API when the stored copy is empty (they already hold site credentials and the WP post ID).
5. `PostPreview`/`GenerateForm` handle an empty body gracefully with a "read on WordPress" link.
