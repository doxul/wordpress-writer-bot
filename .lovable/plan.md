# Fix invented articles for little-known people, and gate them before publishing

## Why the Emma Bugg article was made up

The stored record for that post shows exactly what happened:

- Only **1 paid search** was used for the whole article.
- The encyclopedia lookup did find a record, but under the name **"Emma Bug"** (one "g"). Because the Wikipedia step demands that every word of the typed name appear in the page title, "Emma Bugg" failed the match and **the biography was never read**.
- Because a record *was* found, the extra-research allowance for unknown people was **not** unlocked — the system assumed she was well documented.
- The only facts that survived were date of birth, place, height and occupation. Everything else in a 19,000-character article — family, schooling, career milestones, earnings — was written from nothing.

So it is not that "there is no info on Google". It is that the good sources were skipped and no check stopped the empty article from being published.

## The fix

### 1. Actually read the biography sources

- Match the encyclopedia page even when a name differs by an accent, a doubled letter or a middle name, and follow redirects/alternate names instead of giving up.
- Stop rejecting pages whose occupation isn't on a hand-written list of professions (the current list has no adult performers, athletes' niches, authors, and more). Any page that opens like a biography of a person counts.
- Add the first-page sources we currently ignore: **IMDb**, and the strongest other biography-style results on page one (encyclopedia mirrors, birthday/bio databases, established outlets), read for free before any paid search.
- Use the corrected/canonical name for these lookups, so "Emma Bugg" reaches the "Emma Bug" page.

### 2. Measure how much real material we actually have

Before writing, score the research: does it contain a date of birth, a birthplace, an occupation, named credits or works, named family or education, and any figure with a source? Thin material triggers, in order:

1. more free lookups (encyclopedia variants, IMDb, page-one bios),
2. then the extra paid searches that already exist for unknown people (currently unlocked only when no record is found at all),
3. and if it is still thin, the article is written in a **short, honest shape** — what is genuinely known — instead of a full-length biography with invented sections.

### 3. Quality check before anything is published

A grounding check runs on the finished article: the concrete claims it makes — people's names, towns, schools, employers, years, titles, money figures — are compared against the research that was collected. An article fails when a large share of those specifics appear nowhere in the research, or when whole sections are padding with no verifiable fact.

On failure: **one automatic re-run** with the deeper research path. If it fails again, the article is **not published and not scheduled** — the topic is recorded on the run as `unverifiable_subject` with what was missing.

The existing checks stay (fictional-character mismatch, placeholder text, far-too-short bodies).

### 4. A list of the "very unknown" names

Topics that fail, and topics written in the short shape because material was thin, are recorded on the run and included in the Bulk Job History CSV export with the reason and the sources that were found. That gives you a downloadable list of names to drop or handle by hand.

## What stays untouched

Templates, prompts, layout, the At-a-Glance box, image search, the Searlo credit budget for well-documented people, and the name-matching/duplicate work just finished.

## Technical notes

- `supabase/functions/generate-post/index.ts`
  - `fetchWikipediaResearch` (:7945): replace the all-tokens title test with a per-token fuzzy match (Damerau-Levenshtein ≤1, accent-folded) plus redirect/alias resolution; replace the `looksLikePerson` profession whitelist with a biography-opening test (`born <date>` / `is a/an <nationality> <noun>`) and keep a non-person rejection for works/products only.
  - New `fetchImdbBio(name)` and `fetchPageOneBios(name)` helpers reusing the existing free Bing/DDG snippet path (`freeNetWorthSnippets`, :1815) and the shared 8s-timeout/retry fetch; feed results into `gatherArticleResearch` (:8073) as sources `[2]`/`[3]` inside the current `TOTAL_CAP` of 10,000.
  - New `scoreResearch(researchBlock, bioFields)` → `{ score, missing[] }`; call `unlockThinSubjectBudget()` on a low score even when `subjectClass.hasRecord` is true (:8318), and select the short article shape when the score stays low after escalation.
  - Quality gate (:14545): add a grounding pass that extracts proper nouns, 4-digit years and currency figures from `plainForGate`, normalises, and computes the share absent from the research block + bio fields; fail above a tuned threshold. Return `rejected: true`, `rejectReason: 'unverifiable_subject'`, plus `researchScore`/`missing` in the response.
  - Re-run: on first grounding failure, re-invoke the writer once with the escalated research and `deepResearch` set, before rejecting.
- `supabase/functions/bulk-generate/index.ts`: record `thin_subject` / `unverifiable_subject` outcomes in `completed_posts` (same shape already used for rejects) and skip publishing.
- `src/components/history/BulkJobHistory.tsx`: surface the new outcomes and add them to the CSV export columns.
- Bump `BUILD_TAG` / `BULK_BUILD_TAG`, redeploy both functions, then re-run Emma Bugg plus two known names to confirm richer sourced detail, unchanged behaviour for well-documented subjects, and credits per post.

## 5. Site-wide content audit button (CineNetWorth Settings)

A second button next to the name check, working the same way, but checking **content quality instead of names**:

- Walks all ~85k posts in pages, reads each article's own text from the site, and scores it: how many concrete facts it contains (real dates, places, named works, named people), how much of it is padding or hedging, whether it claims money for a fictional character, whether it repeats the same figure everywhere, and whether the subject has any encyclopedia/IMDb record at all.
- Free checks first; a paid search is only spent when a post looks empty and the subject can't be confirmed for free.
- Live progress in Settings (done / remaining / percent / ETA), pause, resume, auto-restart — identical to the name check.
- When finished: a downloadable CSV with title, URL, WordPress ID, status, verdict (`fake_info`, `thin_no_sources`, `fictional_money_claim`, `padding`, `ok`), what was missing, confidence, and the **90-day views/visitors merged from the analytics file you already uploaded** — same merge the name-check CSV uses.

This is report-only: nothing is edited or deleted on the site.

### Technical notes for the audit

- New `content_audit_jobs` / `content_audit_findings` tables mirroring `name_audit_jobs` / `name_audit_findings` (grants, RLS, indexes), plus a claimable `content_audit_posts` queue like `name_audit_names` with `content_audit_claim_batch` / `mark_done` / `bump` RPCs.
- New `supabase/functions/content-audit/index.ts` modelled on `name-audit`: leased resumable worker, parallel batch workers, bounded batch size, heartbeat/stale recovery, self-invocation gated on remaining work.
- Scoring shares the grounding helpers added to `generate-post` (extracted into `supabase/functions/_shared/grounding.ts` so both use one implementation).
- New `src/components/settings/ContentAuditButton.tsx` reusing `NameAuditButton`'s polling/auto-restart pattern and its uploaded-analytics CSV parser (lifted into a small shared helper) for the traffic columns.
