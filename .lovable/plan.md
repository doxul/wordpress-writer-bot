# Name cleanup: every rule we use today, plus a new "couples" rule

## Part 1 — All the rules currently in force

### A. How a name is read out of a URL
1. The address is split on dashes; accents are stripped; everything is lower-cased.
2. Filler words are dropped ("net", "worth", "and", "the", "biography", etc.) and bare numbers are dropped ("100", "20").
3. Repeated words are collapsed once ("russell-kurt-russell" reads as "russell kurt").
4. Pages about a **relative or an estate** are thrown out of grouping entirely — they can never join a person: mother, mom, mum, father, dad, sister, brother, son(s), daughter(s), child/children, kids, family, parents, siblings, cousin, nephew, niece, grandmother, grandfather, grandma, grandpa, widow, widower, estate, heir(s), inheritance, will, foundation, charity.

### B. Which two pages count as the same person (free, no credits)
5. Same number of words, each word matching: identical, or same first letter and up to 2 letters different, or one word is the start of the other with at most 2 extra letters.
6. Two-word names also match in reverse order ("upton kate" = "kate upton").
7. The group name (the "canonical" name) is capped at three words, so a couple page can never become the group's name.

### C. Wrong-name detection (free)
8. Encyclopedia check in bulk for every distinct name. A confirmed match = clean. A confirmed redirect to a different spelling = misspelling.
9. Failed or timed-out lookups are **not** recorded as "no such person" any more — they stay open for a retry.
10. **Ordinary typo:** one word differs, all other words match exactly, and the odd word is 1–2 letters away from the real name.
11. **First-name widening (the Key → Kate rule):** a 3-letter gap is allowed only when the differing word is the *first* name, both versions are 6 letters or shorter, they start with the same letter, and at least half the letters are shared. Surnames never get this leeway ("Sandler"/"Saleh", "Brown"/"Boone" stay separate people).
12. **Site lookalike pass:** each name is compared against every other name on your own site (both directions), and a match is only accepted when the counterpart is confirmed as a real person.

### D. Paid search (last resort)
13. Only names that neither the site nor the encyclopedia can settle get one paid search, and the answer is remembered forever. A suggestion is rejected if it is a film/show/album/character title, fewer than 2 or more than 4 words, just part of the existing name, or shares no word with it.

### E. Merge rules (what actually changes on WordPress)
14. Winner = most views, then most visitors, then published, then shortest address.
15. Losers become private and get a 301 to the winner. Nothing is ever deleted.
16. **Never merged:** number/money-only groups ("500k net worth at 30"), and spouse/partner pages — husband, wife, spouse, partner, boyfriend, girlfriend, fiance, fiancee, ex, ex-husband, ex-wife, married, marriage, divorce, divorced, wedding.
17. Property, death/legal, works and business pages *do* count as duplicates of the person, per your earlier decision.

## Part 2 — New rule: Couples stand alone

New behaviour for an address like `/kurt-russell-goldie-hawn-net-worth/`:

- When a four-word name splits cleanly into two two-word names, **and both of those people already have their own post on the site**, the page is classed as a **couple page**.
- Couple pages go into their own report group, "Couples net worth". They are never redirected, never made private, and never used as a winner.
- The two individual pages are also protected: a couple page can no longer pull "Kurt Russell" into "Goldie Hawn". (This exact thing happened in the earlier run — Kurt Russell's own page was made a loser of Goldie Hawn; it has since been restored.)
- Sanity check so brands and shows are not mistaken for couples: both halves must look like personal names, and pairs where one half is a show, brand or job title ("Shark Tank", "Fox News", "Apple CEO") are left to the existing rules instead.

## Part 3 — What you see before anything runs

A review CSV, report-only, listing every scenario found on the site:

- **Couples** — the couple page, both individual pages, views for each, and what the old run did to them.
- **Wrong names (Key Upton type)** — typed name, suggested real name, evidence, confidence.
- **Duplicate groups** — members, proposed winner, proposed losers.
- **Skipped** — relatives, spouse/partner, money-only, couples, with the reason.

There are **398** four-word pages on the site whose two halves both exist as separate posts — those are the couple candidates to review, and **570** of the pages in that set were touched by the earlier merge run.

Nothing on WordPress is changed until you approve the CSV. No paid searches in this pass.

## Technical notes

- `supabase/functions/name-audit/index.ts`: add `isCouplePage()` — 4 name tokens, both halves present in `wp_slug_cache` for the site as standalone `<a>-<b>-net-worth` posts, both halves person-like (no brand/show/role stopword, alphabetic tokens ≥3 chars). Couple keys are excluded from `personKey()` grouping the way `BLOCKED` words already are, and emitted as `finding_type = 'couple'` rows with both individuals listed in `group_members`.
- Mirror the same exclusion in `public.name_audit_group_chunk` / `name_audit_dupes_chunk` so grouping and the edge function agree.
- `src/components/settings/MergeDuplicatesButton.tsx`: skip `finding_type='couple'` slugs and the individual pages of a couple when building merge groups; record them as `skipped_couple`.
- Cache source bumped to `nameaudit-v5` so old verdicts for couple slugs are re-evaluated once.
- New report export in `NameAuditButton.tsx` grouped by finding type.
- No prompt, template or article-format changes.
