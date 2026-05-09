## Problem

Republish runs successfully but the live joke pages still show the original card style (`box-shadow:0 2px 8px rgba(0,0,0,0.08)`, no left border). Confirmed by curling `https://www.thejokefactory.org/halloween-jokes/`.

Root cause: the joke extractor in `supabase/functions/republish-posts/index.ts` can't parse the new card HTML.

```js
const cardRegex = /<article[^>]*class="jf-card"[^>]*data-jf-key="([^"]+)"[\s\S]*?<div class="jf-body"[^>]*>([\s\S]*?)<\/div>\s*<\/article>/g;
```

The body capture is non-greedy (`[\s\S]*?`) and ends on `</div>\s*</article>`. But `jf-body` now contains nested `<div>`s (the `data-jf-punchline` div and the reveal-button wrapper div). The non-greedy match stops at the first inner `</div>`, so `\s*</article>` never lines up — the regex matches zero cards, `extractJokesFromHtml` returns `null`, and republish sends the existing (old-style) content straight back to WordPress unchanged.

## Fix

Rewrite the extractor in `supabase/functions/republish-posts/index.ts` to be robust to nested divs:

1. First, split the document into individual cards by matching `<article ... class="jf-card" ... data-jf-key="..."> ... </article>` using a tolerant pattern that captures everything up to the next `</article>`.
2. For each card, locate the `<div class="jf-body" ...>` opening tag and slice from there to the card's closing `</article>`. Then trim a trailing `</div>` to get the body inner HTML — this avoids any reliance on greedy/non-greedy nested-div matching.
3. Inside that body HTML, run the existing punchline/setup matching (already preprocesses to remove the punchline div and reveal-button wrapper).

No other behavior changes — slug derivation from `data-jf-key`, `splitJoke` fallback, and `renderJokesHtml` remain identical.

## Apply to live posts

After deploy, click **Republish** on the affected posts (`halloween-jokes`, `christmas-jokes`, `bad-dad-jokes`, `fat-jokes`, etc.). The extractor will now successfully parse the existing cards, re-render with the new left border + darker shadow, save the rewritten HTML to the database, and push it to WordPress.

## Files

- `supabase/functions/republish-posts/index.ts` (extractor only)
