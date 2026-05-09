## Two changes

### 1. Cycle the left border through the 3 theme colors

In `renderJokesHtml` (in both `supabase/functions/republish-posts/index.ts` and `supabase/functions/generate-post/index.ts`):

- Define `const ACCENTS = ['#2D7FF9', '#F47C7C', '#F5A623']` (blue / red / orange — already the joke theme palette).
- For each card, pick an accent deterministically from the card key (`slug + idx`) using a small FNV-style hash, so the same card always gets the same color and re-renders are idempotent.
- Use that color for `border-left: 4px solid <accent>` on the inline `<article>` style.
- Remove `border-left:4px solid #2D7FF9 !important;` from the shared `.jf-jokes-container .jf-card` style block (the `!important` would otherwise overpower the per-card inline color). Keep the rest of the block (background, border, border-radius, box-shadow) intact.

### 2. Fix the missing Delius font

Findings:
- The joke template uses a synthetic `default-joke` id and saves to a Supabase row of `type='joke', is_default=true`. **There is no such row in the database** — meaning Delius was selected in the editor but **never saved** (or saved before the joke override path existed). So `bulk-generate` reads `template.font_family = null`, passes `fontFamily: ''` to `generate-post`, and the renderer falls back to the system font stack. The live HTML on `halloween-jokes` confirms this — joke cards render with `-apple-system, Segoe UI, Roboto…` instead of `Delius`.
- `republish-posts` also strips the font: its `renderJokesHtml` has no `fontFamily` parameter at all, so even if the original post had Delius, re-rendering would lose it.

Fixes:

a) **Persist the font on the rendered HTML** so it survives any republish. In `generate-post` `renderJokesHtml`, add `data-jf-font="<font>"` to the `.jf-jokes-container` wrapper when a font is provided. Keep emitting the existing `<link rel="stylesheet">` Google Fonts tag and the inline `font-family` style.

b) **Make republish font-aware**:
   - Update `extractJokesFromHtml` to also capture `data-jf-font` from the container (regex on the wrapper div).
   - Add a `fontFamily?: string` parameter to `republish-posts`'s `renderJokesHtml` (mirroring the generate-post version): emit the same Google Fonts `<link>` and inline `font-family` stack.
   - Pass the extracted font through `maybeRewriteJokeContent → renderJokesHtml`.

c) **Self-heal the existing live posts**: after deploy, the user re-saves the Delius selection in the joke template editor (so the DB row gets `font_family='Delius'`). For posts already published without the font, the republish path will accept an explicit override — extend `maybeRewriteJokeContent` (and the request body of `republish-posts`) to accept an optional `fontFamily` override, so a one-time republish with `{ fontFamily: 'Delius' }` re-bakes the font into both the stored content and the WordPress HTML. The frontend Republish button doesn't need UI changes for this round; if no override is sent, the function falls back to the `data-jf-font` value (or no font, current behavior).

No other changes — vote column, score, reveal button, container layout, and the script remain identical.

## Apply to live posts

After deploy:
1. Open the Joke template editor, confirm Delius is selected, click **Save**. (This writes `font_family='Delius'` to the joke override row so future generations include it.)
2. Click **Republish** on existing joke posts. The renderer will now emit the Delius `<link>` + `font-family` and the cycling per-card border colors.

## Files

- `supabase/functions/generate-post/index.ts` (renderJokesHtml: cycling colors + `data-jf-font` on container)
- `supabase/functions/republish-posts/index.ts` (renderJokesHtml: cycling colors, accept fontFamily; extractor: capture `data-jf-font`; serve handler: optional `fontFamily` override on request body)
