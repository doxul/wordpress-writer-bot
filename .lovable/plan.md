# Fix "$2107 Million" — roll amounts up to the right unit

## What is wrong

The newest Walter Wang post (WordPress post 124219) shows **$2107 Million** in six places. That is the correct amount ($2.107 billion) written in the wrong unit. An older copy of the same article (post 124185) shows it correctly as $2.12 Billion, so this is not a wrong number — only wrong wording.

## Confirmed cause

Rich-list sites list fortunes in millions ("2107 Million"). When the generator lifts a figure out of the free research text, it keeps whatever unit the source used: the number and the word are copied through untouched. There is no step that notices 2107 millions is really 2.1 billions. The same is true for the figure the writer picks from the extraction step. The only tidy-up that exists converts plain digit amounts like $2107000000 — it never touches an amount that already has a unit word.

## The fix

1. One shared money formatter used everywhere a figure is produced: convert the amount to dollars, then always print it in the largest sensible unit — Thousand under a million, Million under a billion, Billion above that. So 2107 millions becomes $2.11 Billion.
2. Apply it at the three places a figure is chosen: the extraction step's pick, the research-text reader, and the free web pass.
3. Add a final safety pass over the finished article that rewrites any leftover out-of-scale wording (an amount of 1000 or more followed by "Million", or 1000 or more followed by "Thousand") into the next unit up, so amounts the writer typed itself are corrected too.

## Repairing the live post

The Walter Wang page keeps the wrong wording until it is corrected. I will update that one post in place on the site — replacing $2107 Million with $2.11 Billion everywhere, including the "is he a billionaire?" answer — so the address stays the same. I will also scan the other recent posts for the same wording and list anything else affected.

## Technical detail

- File: `supabase/functions/generate-post/index.ts`.
- Add `formatUsdFigure(usd)` (the existing `formatUsd`/`formatUsdLocal` bodies, deduplicated) near the other net-worth helpers; use it for `picked` (~7938), for `vals.push({ raw })` in `extractNetWorthFromResearchText` (~8174), and for the Step 1b free-web figure.
- Extend the final sanitizer's dollar tidy-up (~13882) with a unit-rollup replace: `/\$\s*([\d,]+(?:\.\d+)?)\s*(million|thousand)\b/gi` → re-scale when the number is >= 1000.
- Bump `BUILD_TAG` (line 4) and redeploy `generate-post`.
- Repair post 124219 through the WordPress REST API, as done previously for this article.
