# Name Check for CineNetWorth: fix wrong celebrity names, before and after publishing

Two connected pieces:

1. A stronger name check that runs **before** an article is written, so "Gal Bardot" becomes "Gal Gadot" and "Eddie Glanville" becomes "Eddie Cibrian" — and if that person already exists on the site, the topic is skipped instead of published twice.
2. A new **Name Audit** button on the CineNetWorth site card in Settings that scans all 89k+ posts already on the site and gives you a downloadable CSV of every wrong name, name variation and same-person duplicate, with links to the posts.

## Part 1 — Before writing: work out who the topic actually means

Today the check only fixes small spelling slips against the encyclopedia (Roxa to Rexha). It deliberately refuses bigger jumps, which is why "Bardot to Gadot" and "Glanville to Cibrian" got through. The new check adds a second stage:

1. **Free stage (unchanged):** encyclopedia lookup for a genuine spelling slip.
2. **New search-consensus stage** (only when stage 1 finds nothing solid):
   - Run one paid web search for the name only ("gal bardot"), without the "net worth" keyword, plus free suggestion results.
   - Pull the person names out of the result titles and snippets and count them.
   - Accept a correction only when one person clearly dominates: named in most of the top results, across at least three different sites, sharing at least one exact word with the typed name ("Gal", "Eddie"), and confirmed as a real person page in the encyclopedia.
   - Anything murkier is left as typed and logged, so we never swap in a random celebrity.
3. **Then re-run the duplicate check on the corrected name**, using the existing variation matching, so "Gal Gadot" is caught if you already have that article.
4. Every decision is remembered so the same topic never costs a second search, and the correction is shown in the run history and CSV (`typed name -> corrected name -> reason`).

Per your choice: when the search clearly points at one person, the article is written under the corrected name automatically.

## Part 2 — Name Audit button (Settings, CineNetWorth card)

A new button next to the existing site tools, with live progress and a **Download CSV** link when finished. It runs in the background in small batches and can be paused/resumed, like the slug sync.

How it scans 89,978 posts without a huge bill:

- **Stage A — free grouping (all posts).** Strip article words ("net worth", "biography", "actor", "comedian") from every address, collapse repeated words, then group names that are the same person written differently: same words in another order, one-letter-different spellings, nickname/plural/possessive variants, and sound-alike surnames. Every group with more than one post is a **duplicate/variant finding**. No cost.
- **Stage B — free encyclopedia check** on each distinct name (cached, so repeats are free). Names the encyclopedia matches exactly are marked clean. Names it corrects become **misspelling findings**.
- **Stage C — paid search** only for names neither stage could confirm, using the same consensus rule as Part 1. Those become **wrong-person findings** ("Eddie Glanville" -> "Eddie Cibrian"). You said no budget cap, so this runs until the queue is empty; the job shows how many searches it has used so far and can be paused at any point.

Findings are stored, so the CSV can be re-downloaded and the scan resumed rather than repeated.

### CSV contents

One row per finding: post title, post URL, WordPress ID, status (published/scheduled), finding type (misspelling / wrong person / duplicate variant), suggested correct name, confidence, what the evidence was (encyclopedia page or search results), group ID, and the other posts in the same group with their URLs.

Nothing on your site is changed by the audit — report only, as you chose. Once you've read the CSV, tell me which rows to rename, rewrite or delete and I'll do that as a separate step.

## Technical notes

- `supabase/functions/generate-post/index.ts`: add `resolveSubjectIdentity()` after the existing `resolveCanonicalSubjectName()` returns nothing. It reuses `searloBuyQuery` with a name-only query (the person's name, no "net worth"/article words — one purchase, counted in the per-post budget with an allowance bump), extracts capitalised 2-3 word candidate names from titles/snippets, scores by document frequency + distinct domains, requires one shared exact token with the typed name and a person-page confirmation via the existing Wikipedia person heuristic. Cache under `NAME_FIX_SOURCE = 'namefix-v4'` in `bio_facts`. Corrected name flows into `effectiveTopic` exactly like the current fix, so title, slug, research, socials and image search all follow.
- `supabase/functions/bulk-generate/index.ts`: re-run the existing `slugVariants` duplicate check against the corrected name returned by `generate-post` before publishing; report `corrected` + `matchedSlug` in the skip report (fields already exist).
- New tables via migration, with GRANTs to `authenticated` and `service_role` and owner-scoped RLS:
  - `name_audit_jobs` (site_id, status, stage, cursor, counts, searches_used, error, timestamps)
  - `name_audit_findings` (job_id, site_id, group_key, finding_type, slug, wp_post_id, title, post_url, suggested_name, confidence, evidence, created_at)
- New edge function `name-audit`: bounded batch per invocation (about 2,000 slugs for stage A, 40 names for stages B/C), single-flight lease + heartbeat, idempotent cursor, self-invokes with a cooldown while work remains, halts on Searlo 402. Reads `wp_slug_cache` (89,978 rows for this site) joined to `posts` for titles/status, and builds URLs from `wordpress_sites.site_url`.
- New `src/components/settings/NameAuditButton.tsx`, added to the site card in `WordPressSettings.tsx` next to the existing tools; polls the job row, shows stage/progress/searches used, and builds the CSV client-side from `name_audit_findings`.
- Shared slug/name normalisation stays consistent with `slugify` in `bulk-generate`, `src/lib/slugify.ts` and `public.topic_slugify`.
- No prompt, template, layout or WordPress-format changes.
