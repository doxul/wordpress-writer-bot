# Show "Reveal Punchline" on every joke

## Why the button is missing on the last generated posts

`renderJokesHtml` only renders the **Reveal Punchline** button when an item has a `punchline` field. The current prompts allow the AI to return either a plain string (one-liner) **or** a `{setup, punchline}` object — and in the last run the model returned mostly plain strings, so those cards rendered as plain text with no button.

## Fix (joke template only — no other templates touched)

### 1. `supabase/functions/generate-post/index.ts`

- **Prompts** (lines ~1547 and ~1551): require **every** joke to be `{ "setup": "...", "punchline": "..." }`. Drop the "plain string OR object" wording. Update the system message to: every item must be an object with both fields. Update the retry/continuation messages (lines ~1579, ~1594) to match.
- **`parseJokesResponse`**: keep the back-compat path for plain strings, but normalize them into `{ setup: "Click to reveal the punchline", punchline: <the string> }` so older/looser AI replies still produce a button.
- **`renderJokesHtml`**: always render the **Reveal Punchline** button. Remove the `j.punchline ?` branch — every card has setup + button + hidden punchline panel. The reveal script (line ~1208) already handles every card uniformly.

### 2. `supabase/functions/bulk-generate/index.ts`

- Update the default `joke_prompt` (line 505) the same way: every item must be `{setup, punchline}`. Strings are no longer acceptable from the AI.

### 3. `mem://features/joke-template.md`

- Update the locked spec: every joke is `{setup, punchline}`; every card shows the Reveal Punchline button.

## Out of scope

Other templates, vote logic, fonts, dedup loop, AI provider routing, scheduling, DB schema. User-saved custom joke prompts are not modified.

## Note on locked content

Joke template + prompt are LOCKED. Approving this plan counts as explicit approval to update the default joke prompt + render function.
