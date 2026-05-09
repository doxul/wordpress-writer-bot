## Joke Template

A new `joke` template type. Title comes from the keyword (like other templates). User supplies one custom prompt (e.g. *"write 50 jokes about {topic}"*). The AI is re-prompted in a loop ("write 50 more, no repeats") until it signals it's out of fresh jokes. The post body is a vertical stack of dadjokes.org-style cards with localStorage up/down vote buttons, themed in the Joke Factory red / blue / orange.

### What gets built

1. **New template type `joke`** wired through:
   - `src/types/index.ts` — add `'joke'` to the type union, add `jokePrompt?: string` field.
   - `supabase/functions/bulk-generate/index.ts` — pass `jokePrompt` and `templateType: 'joke'` to generate-post.
   - `src/components/templates/TemplateEditor.tsx` — new `Joke Article` option in the type select; a single editable prompt field (default below); locked layout/preview block matching the other locked templates.
   - `src/components/generate/GenerateForm.tsx` — `templateType === 'joke'` branch (no item count, no images).
   - `src/stores/appStore.ts` — persist `joke_prompt` column to `content_templates`.

2. **Default joke prompt** (user-editable):
   > Write exactly 50 ORIGINAL short jokes about {topic}. Output ONLY a JSON array of strings, no setup numbering, no markdown, no commentary. Each string is one complete joke (setup + punchline together, max 280 chars). If you have already given me jokes earlier in this conversation, do NOT repeat any of them and do NOT rephrase them. If you genuinely cannot produce 50 more unique high-quality jokes about {topic}, return the JSON literal `"DONE"` instead of an array.

3. **Auto-continuation loop in `generate-post`** (joke branch):
   - Maintain `allJokes: string[]` and a normalized `seen: Set<string>` (lowercased, punctuation stripped).
   - Round 1 prompt: the user's joke prompt with `{topic}` filled in.
   - Round N>1 prompt: append assistant history + a user turn `"Write 50 MORE original jokes about {topic}. Do not repeat any from earlier rounds. Same JSON-array format. Return \"DONE\" if you have no more."`
   - After each round: parse JSON array, dedupe against `seen`, push uniques into `allJokes`.
   - **Stop when** any of: AI returns `"DONE"`, JSON parse fails twice in a row, a round adds < 5 new uniques, or 10 rounds reached (hard cap, ~500 jokes — safety only).
   - Use the existing AI provider routing (Mistral / DeepSeek / Claude / Gemini) — same client the recipe/infolist branches use. Conversation history is sent as proper role-tagged messages so each provider sees prior rounds.
   - Within the 50s edge-function limit: each round is a single AI call, awaited sequentially (must be sequential — each round depends on the previous). Typical: 3–5 rounds × ~6–10s each. If we approach 45s wall-clock, stop early and return what we have.

4. **HTML output (locked layout)** — dadjokes.org-style stacked cards, themed:
   ```text
   ┌──────────────────────────────────────┐
   │  Joke text, large, centered          │
   │                                      │
   │   [▲ 0]   [▼ 0]    #1 / 187          │
   └──────────────────────────────────────┘
   ```
   - Container: `max-width: 720px; margin: 0 auto;`
   - Each joke = its own card: white bg, soft border, 16px radius, generous padding, subtle shadow.
   - Up button: red `#E53935` outline, fills on click. Down button: blue `#1E40AF` outline. Counter pill: orange `#F59E0B` background.
   - Vote counts/state stored in `localStorage` keyed by `jf-vote-{post-slug}-{joke-index}` (value: `up` | `down` | absent) and `jf-count-{...}` for the displayed tally (seeded random 0–50 so cards don't all show 0). One inline `<script>` block at the bottom of the post wires all buttons via event delegation.
   - No external CSS or fonts — all inline so it survives any WordPress theme.
   - H1 title at top: the topic/keyword (matches other templates).

5. **No featured image** for joke posts (mirror the article template — `includeImages: false` enforced for type `joke`).

### Database migration

Add one nullable column to `content_templates`:
- `joke_prompt text` — user's editable joke prompt template.

No new tables. No constraint changes (`posts.ai_provider` is unaffected — joke posts use the existing providers).

### Files touched

- `src/types/index.ts` — type union + new field.
- `src/stores/appStore.ts` — map `joke_prompt` ⇄ `jokePrompt`.
- `src/hooks/useCloudSync.ts` — load `joke_prompt`.
- `src/components/templates/TemplateEditor.tsx` — UI + locked preview block.
- `src/components/templates/Templates.tsx` — type label/icon for "Joke Article".
- `src/components/generate/GenerateForm.tsx` — joke branch (hide item count, hide image options).
- `src/components/bulk/BulkGenerator.tsx` — pass-through (verify, likely no change needed).
- `supabase/functions/bulk-generate/index.ts` — forward `jokePrompt` to generate-post; default-template entry for `default-joke`.
- `supabase/functions/generate-post/index.ts` — new `templateType === 'joke'` branch with the continuation loop and HTML renderer.
- DB migration (one column add).

### Locking

Once approved, the joke template's layout, default prompt, color tokens (`#E53935` / `#1E40AF` / `#F59E0B`), continuation loop logic, and vote-button HTML/JS will be added to project memory as LOCKED, same as the other templates. The user's edited `jokePrompt` text remains protected from any future AI rewrites.

### Out of scope (call out now so it's not a surprise)

- **Real, persistent vote counts.** localStorage means each visitor sees their own tally only — there is no global "1.2k upvotes" leaderboard like dadjokes.org has. That would need a backend endpoint on thejokefactory.org (a WordPress plugin or a Supabase function the WP page calls). Happy to add as a follow-up.
- **Sorting/filtering jokes by votes** on the published page (would also need a backend).
- **Importing the actual logo hex codes.** Using approximate red/blue/orange from the logo screenshot. If you want exact values, paste the three hex codes after approval and I'll swap them in.
