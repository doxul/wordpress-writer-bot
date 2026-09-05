# Fix misspelled names in the topic before writing (research mode only)

## Goal

When research mode is on, look the subject up by name first and quietly correct spelling mistakes in the topic before anything else runs — so a topic like "Laurent and Arry Bourgeois Net Worth" becomes "Laurent and Larry Bourgeois Net Worth" in the title, the article text, the research queries and the image search.

Only spelling gets fixed. The rest of the topic (the "Net Worth" keyword, word order, extra words) is left exactly as typed.

## How it works

1. Before the title is set, take the name part of the topic (everything before "net worth" / "biography" etc., which the code already isolates).
2. Look the name up on Wikipedia (free, no Searlo credits) and take the best-matching article title, following redirects.
3. Accept the correction only when it is clearly the same name, just misspelled:
   - same number of name words, in the same order;
   - each word is either identical or a very close variant (1–2 character difference, e.g. Arry → Larry);
   - the corrected page is a person page (the existing person-check is reused);
   - the correction does not add or remove people, add nicknames in brackets, or bring in extra words like "actor" or a disambiguation suffix.
   Anything else (a different person, a longer official name, a stage name, a low-confidence match) is rejected and the topic stays as typed.
4. If the name matches Wikipedia exactly — which is the case for well-known, correctly spelled subjects — nothing happens at all. So this only ever kicks in for lesser-known or mistyped names, and never rewrites established topics.
5. When a correction is accepted, the corrected name replaces the old one in place inside the topic, keeping the surrounding words untouched:
   `"Laurent and Arry Bourgeois Net Worth"` → `"Laurent and Larry Bourgeois Net Worth"`.
   The corrected topic then flows into the title, slug, subject name, strict-subject guard, research queries, family lookups and image search — one consistent name everywhere.
6. Every decision is logged (`Name fix: "X" → "Y" (accepted)` / `rejected: reason`) so it can be audited after a bulk run.

## What stays untouched

- Research mode off → no name lookup, no change.
- No new Searlo queries; the per-post Searlo budget stays at 12 (this uses free Wikipedia only).
- No prompt, template, layout, paragraph-splitting, At A Glance, or image-selection changes.
- Keywords the user typed are preserved; only misspelled name words inside them are corrected.

## Technical notes

- All work lands in `supabase/functions/generate-post/index.ts`.
- New helper `resolveCanonicalSubjectName(rawName)` placed near `fetchWikipediaResearch` (L5686), reusing `wikiApiJson`, the existing `WIKI_UA`, the 8s timeout / 2 retries, and the person-page heuristic. Hard 5s overall budget; on timeout or failure it returns `null` and the topic is unchanged.
- Acceptance test: token-aligned Damerau–Levenshtein per word, distance ≤ 2 and ≤ 40% of word length; reject if token counts differ, if the candidate title contains parentheses/commas, or if the person-check fails.
- Runs right after `useResearch` is computed (L4420) and before `const title = topic` (L4434). `topic` becomes `let effectiveTopic` (or a shadowing `const topicFixed`) and every downstream use of `topic` in the article path reads the corrected value; `subjectName` extraction (L6413) then derives from it automatically.
- Correction is recorded on the generated post response so the bulk log can show it; the original typed topic is kept in the log line only.
- Bump `BUILD_TAG` to `v2026-09-05-canonical-name-fix`, deploy `generate-post`, then re-run one typo topic ("Laurent and Arry Bourgeois Net Worth") and one well-known topic ("Tom Cruise Net Worth") to confirm the first is corrected and the second is untouched.
- The existing live page `laurent-and-arry-bourgeois-net-worth` keeps its URL unless you want it regenerated under the corrected title (say the word and I will republish it).
