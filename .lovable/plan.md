# Include the number-figure pages in the duplicate cleanup

Right now pages whose whole title is an amount — "500k net worth at 30", "how much is 500 000 dollars", "1 million net worth" — are deliberately left out twice over: the scan throws money words and digits away when it builds the name, and the merge step skips any group that is only numbers. So these pages never appear as duplicates and never get merged.

You want them in. This plan brings them in as their own kind of group, without letting them contaminate the people groups.

## New behaviour

1. **Amounts become part of the name instead of being thrown away.** The scan normalises every figure to one form, so all of these land on the same key:
   - 500k = 500,000 = 500 000 = 0.5 million = half a million
   - 1m = 1 million = 1,000,000 = one million
   - 1b = 1 billion, 100k = 100,000, and so on.
   Words that carry no meaning ("net worth", "how much is", "a year", "dollars", "usd", "in the bank") are still dropped.

2. **Number pages are grouped only with other number pages.** A page whose name is an amount can never join a person's group, and a person can never join an amount group. This keeps "Kate Upton" safe from "500k".

3. **Exact and near duplicates both count.** Two amount pages group together when the amount matches after normalising and the remaining words mean the same thing:
   - same amount, same qualifier: "500k net worth at 30" and "500,000 net worth at age 30" — duplicate
   - same amount, no qualifier either side: "500k net worth" and "half a million net worth" — duplicate
   - same amount, different qualifier: "500k at 30" and "500k at 40", or "500k salary" vs "500k net worth" — kept apart, reported as near duplicates for you to judge, not merged automatically
   - different amount: never grouped.

4. **The merge step accepts number groups.** The rule that skipped them is removed. Winner is picked by traffic exactly as for people (views, then visitors, then published, then shortest address); losers become private and get a permanent redirect to the winner. Near-duplicate rows are reported only and never touched.

5. **Couples rule stays as agreed** — a couple page with two standalone people is protected and reported separately, never merged.

## What you get before anything changes

A report-only rescan, free, no paid searches and no changes on WordPress, then one review file with clearly separated sections:
- Couples pages (left alone)
- Wrong names (Key Upton → Kate Upton style)
- Person duplicate groups
- **Number/amount duplicate groups (new)**
- **Number/amount near duplicates — same amount, different qualifier (new, review only)**
- Skipped pages and why

You review it, and only then do I run the merge.

## Technical notes

- `supabase/functions/name-audit/index.ts`: add `amountKey()` — normalises digit groups, k/m/b/thousand/million/billion, spelled-out "half a million"/"one million", and strips money filler; emits keys as `amount:500000` plus a qualifier suffix (`@30`, `salary`, none). `personKey()` returns the amount key for such slugs and grouping refuses to mix `amount:` keys with person keys. Bump cache source to `nameaudit-v5`.
- New SQL migration mirroring the same normalisation inside `name_audit_group_chunk` (and the qualifier split in `name_audit_dupes_chunk`), so the database-side grouping agrees with the edge logic; keep the existing filler and blocked-relative arrays.
- Near duplicates are written to `name_audit_findings` with `finding_type='amount_near'`; exact ones as `duplicate_variant` with `group_key` prefixed `amount:`.
- `src/components/settings/MergeDuplicatesButton.tsx`: drop `isNumericOnlyGroup` from the merge filter, keep `SPOUSE_WORDS`, skip `finding_type` of `couple` and `amount_near`, and report those as `skipped_couple` / `skipped_near`.
- `NameAuditButton.tsx`: export grouped by finding type into the sections listed above.
- No prompt, template, article-format or WordPress-format changes; the scan itself is report-only and uses no paid searches.
