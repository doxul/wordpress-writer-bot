# Match dadjokes.org card design + "Reveal Punchline" button

Joke template only. No other templates, generation logic, or prompts changed beyond what's required for the punchline split.

## What changes visually (renderJokesHtml in `supabase/functions/generate-post/index.ts`)

Match the reference exactly:

- Card: white background, `border-radius: 8px`, **no left accent border**, soft drop shadow `0 2px 8px rgba(0,0,0,0.08)`, ~18px 24px padding, 16px gap between cards.
- Vote column on the left:
  - Filled blue thumbs-up icon (top), filled red/pink thumbs-down icon (bottom), score number between them in small blue text.
  - Idle colors: blue `#2D7FF9` up, pink `#F47C7C` down (filled, not outline).
  - On click: keep filled, score updates (existing localStorage logic preserved).
- Body:
  - **One-liner jokes** (no Q/A split): show the joke text inline, no button.
  - **Q&A jokes** (has a punchline): show the setup as the question, then a blue **`REVEAL PUNCHLINE`** button (`#2D7FF9` bg, white uppercase bold text, ~10px 18px, rounded 4px). Click → button is replaced by a light-blue panel (`#EAF2FE` bg, blue text `#2D7FF9`, padded, rounded) containing the punchline. Pure inline JS, no framework.
- Keep the existing localStorage vote persistence and the per-card seeded base score.
- Remove the red/blue/orange left-border rotation (dadjokes uses subtle/none — matches the screenshot).

## What changes in the prompt (joke seed only)

To support Reveal Punchline we need the AI to mark which jokes have a punchline. Minimal change to the locked seed:

- Updated default `joke_prompt` (and the inline fallback at line 1525): ask for a JSON array where each item is **either** a plain string (one-liner) **or** `{ "setup": "...", "punchline": "..." }` (Q&A). Keep all other constraints (50 per round, no repeats, "DONE" sentinel, no markdown, ≤280 chars total).
- `parseJokesResponse` accepts both shapes and normalizes to `{ setup: string, punchline?: string }`.
- `normalizeJoke` dedup key uses `setup + '|' + (punchline||'')`.
- `renderJokesHtml` switches layout per item based on whether `punchline` exists.

User-saved custom joke prompts are NOT touched — if the user has overridden the prompt, their version is used as-is (current override path stays). Only the built-in default seed string changes.

## Files

- `supabase/functions/generate-post/index.ts` — `renderJokesHtml`, `parseJokesResponse`, `normalizeJoke`, default `joke_prompt` text, inline fallback prompt at line 1525.
- `supabase/functions/bulk-generate/index.ts` — same updated default `joke_prompt` string in the `default-joke` seed (line 505).
- `mem://features/joke-template.md` — document the new card design + setup/punchline shape.

## Out of scope

- Other templates (listicle/article/recipe/infolist) — untouched.
- Joke continuation loop, dedup count, time budget, AI provider routing — untouched.
- Font selection feature — untouched, still applied to the new cards.
- DB schema, WordPress publishing, scheduling — untouched.

## Note on locked content

The joke template + prompt are flagged as LOCKED in project memory. This plan modifies the default joke prompt to add the optional `{setup, punchline}` shape — needed to deliver the "Reveal Punchline" button. Approving this plan counts as the explicit approval to update the locked default joke prompt.
