## Problem

On both live pages (`/funny-jokes/`, `/dad-jokes/`) every joke card shows the literal text **"Click to reveal the punchline"** as the setup, and the *entire* joke is stuffed into the hidden punchline div. So the visitor sees nothing useful until they click — which defeats the whole format.

## Root cause

In `supabase/functions/generate-post/index.ts`, the joke parser (`parseJokesResponse`, ~line 2078) handles two AI output shapes:

1. Array of objects `[{setup, punchline}, ...]` → works correctly.
2. Array of plain strings `["Why did the ...? Because ...", ...]` → **broken**: line 2100 does:
   ```ts
   jokes.push({ setup: 'Click to reveal the punchline', punchline: t });
   ```
   It throws the whole joke into the punchline and uses a hardcoded placeholder as the setup.

The AI for the recently saved custom joke prompt is returning the string form, which trips this fallback for every joke.

`supabase/functions/republish-posts/index.ts` has the same fallback inside its `splitJoke` helper for jokes that can't be cleanly split.

## Fix (no template/prompt changes — the joke template stays locked)

1. **`supabase/functions/generate-post/index.ts`** — add a small `splitJokeText(text)` helper (same heuristic already used in `republish-posts`: split on first `?`, then on last sentence boundary). In `parseJokesResponse`, when `item` is a string, call `splitJokeText` and push the resulting `{setup, punchline}`. Only fall back to `setup: 'Click to reveal the punchline'` if the string truly can't be split (e.g. a single short clause with no terminator) — and even then prefer leaving the whole text visible with no punchline rather than hiding it.

2. **`supabase/functions/republish-posts/index.ts`** — change `splitJoke`'s last fallback from `{ setup: 'Click to reveal the punchline', punchline: t }` to `{ setup: t }` (no hidden punchline) so existing broken cards get re-rendered with the joke text visible when republished.

3. **Backfill existing published posts** — once the fixes are deployed, the user can open the affected posts in the queue and hit **Republish** on the bulk job; `republish-posts` already re-renders joke HTML via `maybeRewriteJokeContent`, so the cards on `/funny-jokes/` and `/dad-jokes/` will repaint with correct setup + punchline. No DB migration needed.

## What stays untouched

- The locked joke template prompt and the `renderJokesHtml` card layout/colors/voting logic.
- All other template types.
- The save flow, DB schema, and the `joke` check-constraint added earlier.

## Verification

- Trigger a new joke bulk job → inspect a generated post: setup div contains real setup text, reveal button hides only the punchline.
- Republish one of the existing dad-jokes posts → reload `/dad-jokes/` → cards now show the setup line instead of "Click to reveal the punchline".
