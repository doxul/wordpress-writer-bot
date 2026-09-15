# One file, every group, wrong names inside their real person's group

You are right — three files was the wrong call. You get **one CSV** instead.

## What the single file looks like

One row per page, sorted so every group's pages sit together. Columns:

- Group — the correct person's name (e.g. Kate Upton)
- Group size — how many pages are in that group
- Row type — Correct name / Wrong name / Couples page / Amount variant
- Page title
- Page URL
- Page status (published, draft, scheduled, private)
- Name on the page (e.g. Key Upton)
- Corrected name (e.g. Kate Upton) — blank when the page is already correct
- Confidence
- Evidence (why it was matched)
- Views and visitors from your all-time analytics file
- Proposed action — Keep as winner / Redirect to winner / Leave alone (couples, relatives, money-only)

So `key-upton-net-worth` appears as a row in the **Kate Upton** group, right next to `kate-upton-net-worth`, with "Key Upton → Kate Upton" on it. Same for every other corrected name: it lives in the group of the person it actually belongs to, never in a section of its own.

## What is in it

Everything from the finished scan in one place: the 20,601 pages sitting in duplicate groups, the 351 corrected-name pages folded into those groups, and the 281 couples pages shown as their own groups marked "leave alone". Nothing is split out into a separate report anymore.

## Not changing

Still report-only — no renames, redirects, privacy changes or deletions on your site. The old three files stay where they are; the new single file replaces them for review.

## Technical notes

- Build the CSV from `name_audit_findings` joined to `name_audit_slug_keys` (canonical_key/canonical_name) and `name_audit_aliases`, so a `misspelling`/`wrong_person` row inherits the target person's group key rather than its own.
- Traffic columns come from `post_traffic_stats` for site `b845ee0b-0e52-4750-b9cc-12f217a6b5f7`, falling back to blank when a slug has no analytics row.
- Winner/redirect column uses the existing merge ordering (views, then visitors, then published, then shortest slug) without applying anything.
- Sort by group size descending, then group name, then row type so the corrected-name row follows its real person's page.
- Output as a single file in Files; no edge function or scan changes needed.
