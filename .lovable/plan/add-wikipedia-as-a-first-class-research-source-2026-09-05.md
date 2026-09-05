# Add Wikipedia as a first-class research source

## Goal

When research mode is on, pull the subject's own Wikipedia article and feed it to the writer alongside the Google-scraped pages — so articles can name the town someone grew up in, real family members, schools, and actual film/TV credits instead of vague filler.

## Cost answer (short version)

Yes, this can be done with **zero extra cost**.

- Wikipedia's API is free and unmetered — no Searlo credit is used to find or read the page. The subject's page is located by name directly, the same way the "At A Glance" box already does it.
- Mistral tokens stay flat because the research block keeps its existing total size limit. Wikipedia simply takes the top slot inside that same budget and pushes out the weakest scraped blog page. Same input size, much better facts.
- Small bonus saving: when Wikipedia is found, one of the two Searlo lookups ("wiki age born") becomes unnecessary and is skipped, so some posts will use ~1 credit less than today.

## How it works

1. Before the Google research pages are gathered, look up the subject on Wikipedia by name (with a redirect-safe title match, and a person-check so "Pepi Sonuga" doesn't land on an unrelated page).
2. Pull the article text and keep the sections that matter for these articles: lead paragraph, Early life, Personal life, Relationships/Family, Career, and the filmography/discography list (trimmed to the most notable titles).
3. Insert it as source `[1]` in the existing RESEARCH SOURCES block, labelled as the highest-trust source, with the other scraped pages following as `[2]`, `[3]`, …
4. Keep the current total research size limit, so the block does not grow. Wikipedia gets a slightly larger per-source share than a random blog, and the lowest-ranked scraped page drops off if space runs out.
5. If no Wikipedia page exists (genuinely obscure people), behaviour is exactly as it is today — nothing breaks, nothing is invented.
6. The compact versions used for the intro and FAQ sections keep prioritising Wikipedia first, so those calls also get the good facts without getting bigger.

## What stays untouched

- No changes to the writing prompts, template layout, section order, or the "no invented details" rules just added.
- No change to the At A Glance box logic, image search, or bio cascade.
- No new Searlo queries; the per-post Searlo budget stays at 12.

## Technical notes

- All work lands in `supabase/functions/generate-post/index.ts` inside `gatherArticleResearch` (L5658) plus a new `fetchWikipediaResearch(subject)` helper.
- Uses `en.wikipedia.org/w/api.php` (`list=search` then `action=parse&prop=wikitext|text`) with the existing identifying User-Agent, 8s timeout, 2 retries, and the same 60KB pre-regex cap to avoid memory spikes on large pages.
- Section selection by heading regex; filmography rows parsed from the table/list and emitted as `Title (Year) — role` lines, capped at ~15 entries.
- Wikipedia block bypasses `distillPageText` (its prose is already clean) but is capped at 3,500 chars; `TOTAL_CAP` stays 10,000 and `PAGE_CAP` stays 2,000 for scraped pages.
- Reuses the existing `hasWiki` check so the `"<subject>" wiki age born` Searlo query is skipped when the page is found.
- Result is cached into `batchPrepared.research` exactly as today, so batch mode is unaffected.
- Bump `BUILD_TAG`, redeploy `generate-post`, then regenerate one lesser-known subject (e.g. Pepi Sonuga) and one well-known one to confirm richer detail and unchanged token/credit counts.
