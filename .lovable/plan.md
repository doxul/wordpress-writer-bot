# Show why each topic was skipped

Today the skipped list only shows the topic name, so checking a skip means asking me. The reason is already recorded for every skip — it just isn't displayed.

## What you will see

In the running-job panel, each skipped line becomes:

```text
• Bebe Roxa Net Worth — matched bebe-rexha-net-worth (published) → view post
• Paulina Chávez Net Worth — matched paulina-chavez-net-worth (scheduled) → view post
```

- The web address it matched, so a renamed subject is obvious at a glance.
- Whether the existing post is published or scheduled — scheduled ones aren't visible on the live site, which is what made these look like mistakes.
- A link straight to the existing post on your site, when the post number is known.
- If a name was corrected before the check, the line shows it: `Bebe Roxa → Bebe Rexha`.
- Long lines wrap instead of being cut off, and the full text is also in the hover tooltip.

The same detail appears in the job history entry for a finished job, and in the downloadable report, so a run can be audited later.

## Also improved

Skips against scheduled posts currently record only "Already exists on WordPress (future)" with no address. That check will record the matched address and the existing post number too, so future runs show the same detail as the others.

## Technical notes

- `src/components/bulk/BulkGenerator.tsx` — `JobIssuesList`: render `p.reason`, the matched slug, and the status word; link to `${siteUrl}/?p=${p.existingWordpressPostId}` when present; show `p.nameCorrection`/corrected topic when it differs; drop `truncate` for wrapping and add a `title` attribute.
- `src/components/history/BulkJobHistory.tsx` — show the same reason text in the skipped breakdown and add reason/matched-slug columns to the CSV export.
- `supabase/functions/bulk-generate/index.ts` — in the local `wp_slug_cache` duplicate branch, set `reason` to `WordPress slug "<slug>" already exists (<status>)` and include `existingWordpressPostId`, matching the shape the WordPress-API branch already writes. Bump `BUILD_TAG` and redeploy `bulk-generate`.
- No change to skip logic, prompts, templates, or generation — display only, plus richer skip metadata.
