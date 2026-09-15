# Fix Key Upton, and put every wrong name into the group it belongs to

## What I confirmed in your data

The scan finished: 90,090 pages, 8,097 groups, 23,914 findings, 0 paid searches. Two real defects:

1. **Key Upton was never re-examined.** Both "key upton" (draft page) and "kate upton" are in the name pool, and the comparison helper does return Kate Upton as the match for Key Upton — that part works now. But an earlier run had already written down "key upton = clean" into the remembered-answers memory (12 Sep). Any name with a remembered answer is accepted without being looked at again, so Key Upton was skipped in this run and stayed in its own group.
2. **Wrong names are reported in their own group, not the correct person's group.** Of 3,706 wrong-name rows, the group label is the misspelling itself, e.g. `meer mike` suggesting "Meek Mill", `saka steve` suggesting "Sage Steele". Only the lookalike pass folds a wrong name into the real person's group; the main check never does.

A third thing worth flagging: some of those 3,706 rows are not wrong at all — "john ford" is reported as "John Ford", "ruta lee" as "Ruta Lee". Same name, so nothing to fix; they only add noise.

## What I will change

1. **Stop stale "clean" answers from silencing a name.** Remembered answers are still reused for cost, but a name is re-examined whenever it has a same-site lookalike candidate. Key Upton's stale entry is cleared so it is re-decided from scratch.
2. **Fold each wrong name into the correct person's group.** When a name resolves to a different real person, that name's pages get the real person's group label, are recorded as an alias, and appear inside that person's group alongside their existing pages — the same behaviour the lookalike pass already has. So `key-upton-net-worth` lands in the Kate Upton group, not a group of its own.
3. **Drop no-change rows.** If the suggested name is the same name after normalising (John Ford → John Ford), no finding is written.
4. **Make the wrong-name pass cover every name.** The candidate helper returns at most 500 names per request and the pass stopped as soon as a short page came back; it now pages through by cursor until the pool is exhausted, so the tail of the alphabet is not cut off.
5. **Re-run the two free stages only** (wrong-name matching and lookalike) over the existing 90,090 pages, reusing all remembered answers. No re-staging, no paid searches.
6. **Verify before reporting done:** `key-upton-net-worth` must appear in the Kate Upton group, Kate Upton's own page must stay the group's real person, and the Kate Upton + Justin Verlander couples page must stay protected and untouched.

Still report-only: no renames, merges, redirects, privacy changes or deletions on the site until you review the report.

## Technical notes

- `supabase/functions/name-audit/index.ts`
  - `mkRows`: accept a resolved `groupKey`; when a suggestion maps to another pool key, set `group_key` to that key's `canonical_key`, update `name_audit_slug_keys.canonical_key/canonical_name` for the wrong name, upsert `name_audit_aliases`, and attach the merged `group_members`; emit the companion `duplicate_variant` row when the target group has more than one page — mirroring the existing lookalike block at lines 1339–1382.
  - Skip a finding when `normTok`-joined suggestion equals the name key.
  - Cached-answer path (lines 1546–1554): re-check a key when `name_audit_lookalike_candidates` returns alternatives for it, instead of trusting a `clean` cache value.
  - Lookalike paging: replace the `pageKeys.length < 200` completion test with cursor exhaustion against the RPC's 500-row page cap; keep the persisted `lookalikeKey` cursor and 20-key verification blocks.
  - Bump `NAME_CACHE_SOURCE` to `nameaudit-v5` for newly written wrong-name decisions while still reading v4 for cost, and delete the single stale `nameaudit:key upton` row.
- New job row via a `regroup`-style entry that skips staging and starts at the wrong-name stage, so the finished job `197fda28-…` and its CSV stay downloadable.
- `NameAuditButton.tsx`: report sections unchanged; wrong names now list under their corrected person's group.
- No prompt, template, article-format or WordPress changes.
