# Detect fictional characters and reject useless net-worth posts

Two protections for net-worth bulk runs, plus a downloadable list of everything that was rejected.

## 1. Spot fictional characters during research

Before the writing starts, the research step already looks the name up on Wikipedia/Wikidata. Add a check on what that lookup says the subject *is*:

- Wikidata "instance of" values for fictional character, fictional human, literary character, television/film/anime/comics character, and similar.
- The one-line description and the opening sentence of the article ("fictional character in the Netflix series Wednesday", "character created by...", "protagonist of the novel...").
- Pull out useful extras when found: the franchise/title it belongs to, the medium (TV, film, novel, cartoon, game), the creator, and the actor who plays the character.

When the subject is fictional, the research handed to the writer starts with an explicit instruction block, for example:

```text
IMPORTANT — THIS SUBJECT IS A FICTIONAL CHARACTER.
Enid Sinclair is a fictional character in the Netflix series "Wednesday", played by Emma Myers.
- Never state or imply the character has a real net worth, salary, income, house, car, or investments.
- Write about the character (role, story, popularity) and about the real actor who plays her,
  including the actor's real career and earnings where known.
- Do not invent in-universe money figures, brand deals, or assets.
```

The heading figure and the At-a-Glance rows switch to a character-appropriate form (medium, first appearance, portrayed by, creator) instead of net-worth/family rows that don't exist for a character.

## 2. Reject articles that have nothing real behind them

A quality gate runs after research and again after the article is written. A topic is rejected (no publish, no draft on the site) when:

- Research found essentially nothing about a real person or a real fictional work — no encyclopedia record, no date of birth or place, no occupation, and no usable source text.
- Or the finished article fails a sanity check: it is far too short, it repeats the same fabricated figure everywhere, it contains placeholder/hedging text ("no information is available", "as an AI"), or it claims a net worth for a fictional character even after the instruction above.

Rejected topics don't get published or scheduled; they're recorded on the run with the reason (`fictional_no_source`, `insufficient_research`, `low_quality_output`) so nothing silently disappears. Balanced strictness: a topic is only rejected when the research clearly found almost nothing real — a thin but genuine subject still gets written.

## 3. Downloadable rejected list in History

- Each run row in Bulk Job History gets a small download button that exports that run's rejected/skipped names as a CSV: name, reason, date, template, site.
- A single "Export all rejected" button above the table exports the same columns across every run.
- The names and reasons already live on each run record, so no new tables are needed — the export reads them directly.

## Technical notes

- `supabase/functions/generate-post/index.ts`: add a `classifySubject()` step alongside the existing Wikidata lookups (`fetchWikipedia`, `:7825`) that returns `{ isFictional, franchise, medium, portrayedBy, creator, confidence }`; feed the result into `buildResearchDigest` (`:7103`) as a prefixed instruction block and into the At-a-Glance builder. Reuse the existing `NON_PERSON` heuristics rather than adding new network calls where possible.
- Extend the response with `rejected: true` and `rejectReason` when the quality gate trips, and return `success: true` so `bulk-generate` treats it as a controlled skip rather than a crash.
- `supabase/functions/bulk-generate/index.ts`: handle `rejected` by pushing `{ topic, skipped: true, rejected: true, reason }` into `completed_posts` (same array already used for duplicate skips, `:1894`/`:2011`) and skipping the WordPress publish path entirely.
- `src/components/history/BulkJobHistory.tsx`: extend `deriveMetricsFromRaw` to collect `rejected_topics` (name + reason), lazy-load `completed_posts` for a job when the summary view lacks them, and add per-row + global CSV export via a `Blob` download helper.
- Bump `BUILD_TAG` and redeploy `generate-post` and `bulk-generate`.
