# Get the real figure from free sources before ever using the fallback

## What went wrong on Walter Wang

Walter Wang is a billionaire — Forbes lists him at $2.1 billion, and Wikipedia, WealthRank and Real Time Billionaires all carry the same number for free. Our post shows $600K, which is one of the six placeholder values. So both earlier steps came back empty and the placeholder was printed for a person whose figure is all over the open web.

Confirmed causes in the generator:

1. The free first pass only reads the general research text we already collected (Wikipedia article + general Google research). Wikipedia's Walter Wang article does not contain the phrase "net worth", so nothing matches and the free pass returns nothing.
2. There is already a free "name + net worth" web scrape (Bing + DuckDuckGo) in the code, but it is wired **only** to fictional characters' actors. Real people never get it.
3. The placeholder pool fires whenever no figure was found, with no check on whether the subject is actually an obscure person. A Forbes-listed billionaire and an unknown local musician are treated identically.
4. The outlier guard can also shrink a correct large figure: it rejects any pick more than 5x the smallest candidate, so a genuine $2.1B next to a stray "$500 thousand" scrape artefact gets pulled down.

## The fix

**Step 1 — free research text** (unchanged).

**Step 1b — new free web pass for every real person.** Run the existing free Bing + DuckDuckGo "name net worth" scrape, plus a direct read of the person's Forbes profile and Wikipedia page, and extract the figure from those snippets. Weight known-good hosts (forbes.com, celebritynetworth.com, wikipedia.org, bloomberg.com, wealthrank/realtimebillionaires) above random blogs. No paid credits used.

**Step 2 — paid search** (unchanged, still capped at the current credit budget, still skipped when credits are exhausted).

**Step 3 — placeholder, now gated.** The six-value pool may only be used when the subject is genuinely thin: no encyclopedia record and no billionaire/rich-list signal. If the subject clearly *is* notable but no figure surfaced, print "Not publicly disclosed" style wording instead of inventing a small number, and log it loudly so it shows up in the run history.

**Guard against shrinking real figures.** The min-multiple cap will ignore thousand-scale candidates when a trusted host reports a million/billion-scale figure for the same subject, so scrape artefacts can no longer drag a billionaire down.

**Sanity floor.** A subject with a Forbes/rich-list record can never be assigned a thousand-scale figure, mirroring the guard that already exists for working actors.

## Then

Bump the build tag, redeploy the generator, and repair the Walter Wang post in place so it shows the correct billion-scale figure with its source.

## Technical notes

All changes live in `supabase/functions/generate-post/index.ts`:

- Reuse `freeNetWorthSnippets` (line ~1790) for real subjects; add Forbes profile + Wikipedia fetch into the same helper's output.
- Insert Step 1b between the Step 1 research-text pass (~8208) and the Step 2 paid block (~8228), feeding `extractNetWorthFromResearchText` with a trusted-host bias.
- Gate `pickFallbackNetWorth` (~8286) on `!subjectClass.wikiTitle && !richListHit`.
- Relax `exceedsMinCap` in the sanity block (~8010) when a trusted-host figure is million/billion-scale.
- No schema, prompt, template or WordPress-layout changes.
