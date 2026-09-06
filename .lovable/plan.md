# Fix the John Wick skip, the fake $500K/$600K net worths, and the Tom Cruise fact box

## What I checked in the last run (job of 06 Sep, 5 topics)

- John Wick was recorded as skipped with reason `too many "no information available" statements (8)` and **`isFictional: false`** — so the new character detection did **not** recognise him, the article was written as if he were a real actor, came out empty, and the quality gate correctly threw it away. The skip is the safety net working; the miss is the detection.
- Tom Cruise's stored figure is **$500K**, Keanu Reeves' is **$600K**. Those two values are members of a hard-coded six-value list (`$500K, $600K, $700K, $800K, $900K, $1 Million`) that the generator picks from **when the money lookup comes back with nothing**. So no wrong figure was "found" — the lookup produced nothing and a made-up small number was published anyway. John Wick's $900K came from the same list.
- Tom Cruise's fact box: Full Name = "Tom Cruise: All the World's A Stage" (that is the title of a work, not a person — the encyclopedia lookup matched the wrong record), Spouse = "Mimi Rogers From" (a cut-off sentence fragment scraped from a fan site, with no marriage years, even though his three marriages exist as proper records).
- The "$13" break is not in the heading — it is the first paragraph of the Net Worth section: `...grossed over $13.` then a new paragraph `3 billion worldwide.` The sentence splitter itself already refuses to break before a digit (I read and traced it), so the break is coming in earlier than the splitter; the first step below is to confirm exactly where, then guard it.

## Why these keep coming back

Each earlier fix hardened one specific path. The six-value list was meant for lesser-known people, but nothing in the code ties it to that condition — it fires for anyone whose figure step returns empty, famous or not. Same pattern for the fact box: the encyclopedia record was accepted without checking it belongs to a person, and scraped spouse text without checking it is a name.

## The fix

**1. Take the figure from the research we already have, and keep the six-value list for unknowns only**
- The net-worth figure step currently runs its own search and, when it comes back empty, silently drops to the six-value list — with no check of whether the person is well known. That is why Tom Cruise got $500K.
- Change: when that step finds nothing, read the figure out of the Google + Wikipedia research text already gathered for the article (the pages that mention "net worth" for this subject) before anything else. No extra searches, no extra cost.
- The six-value list is used **only** when the subject has no encyclopedia record — i.e. genuinely lesser-known people, exactly as intended. A subject with a Wikipedia/Wikidata record can never receive a list value: if no figure is found for them, the post is rejected with reason `no_networth_evidence` and appears in your downloadable rejected list.
- Feed that step the **clean celebrity name** ("Tom Cruise"), not the raw topic string "tom cruise net worth" that is passed today — a likely reason it returned nothing for both of these.
- Log, per post, where the figure came from (research text / search / unknown list), so a wrong figure is traceable in one query.


**2. Make fictional-character detection actually catch names like John Wick**
- Normalise the name before lookup (case, stray words) and follow encyclopedia redirects, so "John wick" resolves rather than missing.
- Accept the fiction signal from more shapes: a character page, a "fictional character in…" opening sentence, a page that is the film/series with a character section, and the `Character (franchise)` disambiguation form.
- When detected, the existing character path takes over (no money lookup, character fact box, fiction-aware writing) instead of the empty real-person article.

**3. Fix the fact box errors**
- Reject an encyclopedia record that is not a person (a book, film or documentary) as the source of Full Name; require the matched record's name to overlap the topic name. On mismatch, fall back to the topic name rather than a work's title.
- Full Name never accepts a colon-subtitle or a value longer than a real name.
- Spouse/partner values must be person names: fragments ending in a dangling word ("from", "and", "with"), sentence remains and snippet text are rejected. Prefer the structured marriage records with the agreed `Name (m. YYYY–YYYY)` format, which exist for Tom Cruise, over fan-site scrapes.

**4. Stop the mid-number paragraph break**
- Confirm where the break enters (writer output vs. a later pass) from the stored text, then add a rejoin guard after paragraphing: a paragraph that starts with a digit and follows a paragraph ending in a number-plus-full-stop is merged back, wording untouched — the same guard already used by the repair tool for published posts.

**5. A final check before publishing**
- Before a post goes to the site, verify: the figure did not come from the unknown list for a subject that has an encyclopedia record, Full Name looks like a name, Spouse/Children/Parents look like names, and no paragraph starts with a digit. Anything that fails is repaired or the post is rejected with a reason — no value judgement on the size of the figure, only on where it came from.

## Verification

- Re-run the same five topics (Tom Cruise, Keanu Reeves, John Wick, Enid Sinclair, Kenny McCormick) and report per topic: figure and its source, fictional yes/no, fact box rows, and any rejection reason.
- Expected: Tom Cruise and Keanu Reeves with realistic sourced figures or an explicit rejection (never $500K/$600K), John Wick as a character article, Tom Cruise's Full Name "Tom Cruise" and Spouse as the dated marriage list.
- Confirm paid search credits per post stay in the current 12–14 range (every added check is free).
- The three already-published posts (Tom Cruise, Keanu Reeves) can be regenerated in place afterwards on your go-ahead.

## Technical notes

- `supabase/functions/generate-post/index.ts`: gate `pickFallbackNetWorth` (`~6940-7048`) on "no encyclopedia record", otherwise `rejected: true, rejectReason: 'no_networth_evidence'`; before that fallback, add a figure extraction pass over the already-gathered research text (`gatherArticleResearch` output) scoped to sentences mentioning net worth for this subject; pass the cleaned subject name into `extractNetWorthFromTopic` (`~6722`) instead of `topic`; harden `classifySubject` (`~4512`) with title normalisation, redirect following and broader instance-of/lead-sentence matching; add non-human entity rejection and name-overlap verification in the Wikidata block feeding `bioData.fullName`; extend the spouse validator to reject dangling-preposition fragments; add the digit-start rejoin pass after `splitProsePer3Sentences` (`~10124`); add the pre-publish check.
- `supabase/functions/bulk-generate/index.ts`: already handles `rejected` skips — new reasons flow into `completed_posts` and the History export unchanged.
- Bump `BUILD_TAG` and redeploy `generate-post`.
