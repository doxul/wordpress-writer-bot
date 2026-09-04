# Fix: Paragraph Spacing Not Rendering

## What I found
The 3-sentence splitting itself is working. In the Walter Wang post the intro is correctly cut into two 3-sentence chunks — but both chunks sit inside a single raw `<!-- wp:html -->` block as plain text with a blank line between them:

```text
<!-- wp:html -->
Walter Wang was born on March 25, 1965 ... political science.

After graduating, Wang returned ... related enterprises.
<!-- /wp:html -->
```

HTML collapses that blank line, so on the live page it renders as one continuous paragraph. The cause: the AI returns prose as bare text (no `<p>` tags), and the block splitter only converts existing `<p>`, `<h2>/<h3>`, `<ul>/<ol>` into blocks — anything else, including plain prose, is passed through untouched as `wp:html`. The `margin-bottom:1em` rule is only applied to `<p>` tags, so it never gets attached.

## The fix
In the article block emitter, plain-text runs must become real paragraph blocks:

1. When a leftover (non-tag) text run is encountered, split it on blank lines.
2. Wrap each resulting piece in its own `wp:paragraph` block with `margin-bottom:1em` and the body colour, instead of dumping the whole run into one `wp:html` block.
3. Pieces that actually contain block markup (tables, divs, images, iframes, embeds, the Net Worth / At-a-Glance boxes) still go out as `wp:html` verbatim — only bare prose is wrapped.

This keeps every existing visual style intact and applies to intro text, H2 section bodies and the FAQ section alike.

## Republish the three affected posts
After the fix, re-run publishing for the three named posts so the live pages get the corrected block markup:
- Walter Wang
- Laurent and Larry Bourgeois
- Pepi Sonuga

Only the content markup is updated — text, images and At-a-Glance data stay as they are.

## Technical detail
- File: `supabase/functions/generate-post/index.ts`, `splitToBlocks` (~line 11014).
- Add a `pushRaw(text)` helper used for both the `before` run (~11040) and the `tail` (~11059): splits on `/\n\s*\n/`, and for each piece emits `wpParagraphArt(piece, withExtras(withColor('')))` when it has no block-level tags, else `wpHtmlArt(piece)`.
- Bump `BUILD_TAG`, redeploy `generate-post`, then republish the three posts via the existing publish path and verify the live HTML contains separate `wp:paragraph` blocks with `margin-bottom:1em`.
