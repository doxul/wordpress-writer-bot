# Status of the running scan, and one real defect to fix

## Is it progressing? Yes.

- Job `0bd662d5...` is running, stage "lookalike", heartbeat current (seconds old).
- It moved from 43,440 to 43,840 names in about two minutes (~200/min) while I checked.
- Lookalike matches found so far: 33 (previous run found 11).
- Free encyclopedia memory has grown to 68,198 remembered names.
- No failed invocations, no errors on the job, and paid searches are still 0.
- It will finish on its own, in the background, with the window closed.

## But it will still miss Key Upton

Confirmed from the data, not guessed:

- Both "key upton" and "kate upton" are in the name pool, each with 2 posts, so both qualify for comparison.
- The comparison helper is asked for names "after the last position reached". That cut-off is applied to **both sides** of the comparison, so a name can only be compared with names that come later in the alphabet.
- "Kate" comes before "Key", so by the time the scan reaches "Key Upton", Kate Upton has been dropped from the comparison pool. Asking the helper for candidates starting just before "key upton" returns nothing for it — it jumps straight to "Keys Madelyn".
- Earlier, when Kate Upton was the name being examined, Key Upton was its lookalike — but Kate Upton is a confirmed real person, so the scan correctly moved on without flagging her.

Net effect: roughly half of all lookalike pairs are never compared — every pair where the correctly spelled name sorts earlier than the misspelling.

## The fix

1. Change the comparison helper so the alphabetical cut-off applies only to the name being examined, never to the pool it is compared against. Both directions of every pair then get considered.
2. When a pair is found, evaluate the side that has no encyclopedia person page (rather than skipping the pair because the other side is a real person).
3. Let the current pass finish (it is nearly through the alphabet and costs nothing), then rerun only the lookalike stage with the corrected comparison, reusing the 68,198 remembered encyclopedia answers so it is fast and still free.
4. Verify Key Upton is flagged against Kate Upton before reporting done, then produce the report CSV.

Still report-only: no renames, merges, redirects, privacy changes or deletions on the site, and no paid searches.

## Technical notes

- `public.name_audit_lookalike_candidates`: the `names` CTE applies `person_key > p_after` and is used for both `indexed a` and `indexed b`. Split it: keep the cursor filter for the `a` side, build `b` from the unfiltered eligible pool (`n >= 2`, 2–3 tokens). Keep the existing narrowing (same remainder, same token position, same initial, length delta ≤ 2), the materialized CTEs and the 45s statement timeout.
- `supabase/functions/name-audit/index.ts` lookalike consumer: the `wikiVerdict.get(k) === 'person'` early-continue at the top of the per-key loop should not discard the pair — when `k` is a confirmed person but an alternative is not, run the odd-name check on that alternative instead. Keep the two-sided `wikiCheck` verification, `nameaudit-v4` cache reuse, cursor persistence and 20-key blocks unchanged.
- Rerun resets `groups.lookalikeKey`/`lookalikeDone` for the existing job and re-enters `lookalike`; existing findings and the completed grouping stages stay untouched.
