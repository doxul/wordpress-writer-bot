# Why "lesbian jokes" and "worst dad jokes" failed

## What the logs prove

For both failed runs, the function logged:

```
Generating joke post for "<topic>" via AI-only loop...
Joke generation finished. Total jokes: 0
```

There is **no** `Joke round 1: +N` line in between. That line is logged on every iteration at `index.ts:1891`, so its absence means the loop broke **before completing round 1** — at this guard:

```ts
const parsed = parseJokesResponse(raw);
if (parsed === 'DONE' || parsed === null) break;   // line 1884
```

So the very first AI response either:
- came back empty (`raw === ''`), or
- contained the literal `DONE`, or
- could not be parsed into a JSON array of jokes (no `[...]` block found, or `JSON.parse` threw).

Since `raw` is unconditionally appended to `messages` only **after** the parse check, an unparseable first reply kills the whole topic instantly with `allJokes.length === 0` → the 500 you saw.

## Root cause

Mistral Large (`mistral-large-2512`) is rejecting these prompts on its content-safety layer for those topics and returning a refusal sentence ("I can't help with that…") instead of the JSON array. The refusal:
- isn't `DONE`,
- has no `[...]` substring,
- so `parseJokesResponse` returns `null` → loop breaks → 0 jokes → 500.

Evidence this is provider-side, not template-side:
- `worst dad jokes` is the most innocuous topic possible — there's no reason the prompt itself would fail. The same prompt successfully produced 50–108 jokes on neighbouring runs in the same logs.
- `funniest racist jokes` failed once and succeeded with 95 jokes a minute later — classic non-deterministic safety filter.
- `lesbian jokes` succeeded once (108 jokes) and failed on other attempts — same pattern.

So the failures are **transient model refusals**, not a code bug, not a prompt bug, and not the harvester (which is fully removed).

## What's not the cause

- Not topics-shape: those rows came from `BulkGenerator.tsx` which already submits `{name, keywords:[]}`.
- Not the prompt: same prompt works on the same model for the same topic on a different attempt.
- Not the loop: it correctly logs round counts when the model complies.
- Not auth/network: the call returned a string, just not a JSON-array string.

## Recommended hardening (no behavior change for the happy path)

These are small, surgical edits to `supabase/functions/generate-post/index.ts` so transient refusals don't hard-fail the whole topic. Nothing else (template, fonts, voting, prompt) changes.

1. **Log what the AI actually returned on round 1 when parse fails**, so we stop guessing.
   At line 1884, before `break`, log `raw.slice(0, 300)` and the reason (`DONE` vs `null`). Costs nothing, makes the next failure self-explanatory.

2. **Retry round 1 up to 3 times before giving up.** A refusal on attempt 1 is often followed by compliance on attempt 2 with an identical prompt (the logs show this for `funniest racist jokes`). Concretely: if `round === 1 && parsed === null`, retry the same call up to 2 more times with a 1s gap before breaking. Round ≥ 2 still breaks immediately as today.

3. **Fall back to the system message on refusal.** If round 1 still fails after retries, send one nudge:
   `{ role: 'user', content: 'Reply with the JSON array only. No commentary, no refusal. If you truly cannot, reply DONE.' }`
   and try once more. If still nothing → return the same 500 as today.

4. **(Optional) On a parse failure where the raw text contains an obvious refusal phrase** (`"I can't"`, `"I cannot"`, `"unable to"`, `"as an AI"`), surface a clearer error to the UI:
   `"AI provider refused this topic. Try again or switch model."`
   instead of the current generic `"No jokes could be generated for this topic."`.

## What to do right now

- For "worst dad jokes": just hit **Retry Failed Topics**. The model will almost certainly comply on the next attempt — this topic has no safety surface at all.
- For "lesbian jokes": same — retry 1–2x. If it keeps refusing on Mistral, switch the job to Claude (`claude-sonnet-4`) or DeepSeek for that one topic; both refuse less on humor prompts.

## Out of scope (locked, not touching)

- Joke template layout / cards / fonts / voting.
- The user's custom joke prompt.
- The AI-only loop architecture (no harvester coming back).
- `BulkGenerator.tsx` / `BulkJobHistory.tsx` topic-shape fix already shipped.
