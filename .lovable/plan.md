## Goal

Replace the current joke post HTML in `supabase/functions/generate-post/index.ts` (`renderJokesHtml`) so generated posts look like dadjokes.org cards, themed in Joke Factory red / blue / orange. No changes to the AI prompt, continuation loop, or anywhere else.

## Layout (per card)

```text
┌─[colored left bar 6px]──────────────────────────────────┐
│                                                         │
│   👍                                                    │
│   12     The full joke text, large, bold, dark grey     │
│   👎                                                    │
│                                                         │
└─────────────────────────────────────────────────────────┘
```

- Container: `max-width: 760px; margin: 0 auto;`
- Each card: white bg, 12px radius, 1px light-grey border (`#e5e7eb`), soft shadow, `padding: 20px 24px`, `margin-bottom: 14px`
- 6px solid left border that rotates per card index: red `#E53935` → blue `#1E40AF` → orange `#F59E0B`
- Inner row: flex, vote column (fixed 56px) on the left, joke text fills the rest
- Vote column (vertical stack, centered):
  - Thumb-up SVG (filled, currentColor), grey by default; turns **red `#E53935`** when user has upvoted
  - Net score number (bold, ~1.05rem, dark grey) between the thumbs
  - Thumb-down SVG, grey by default; turns **blue `#1E40AF`** when user has downvoted
  - Whole thumbs are clickable (no pill buttons, no orange counter chip)
- Joke text: 1.1rem, line-height 1.5, weight 600, color `#111827`, no centering — left aligned like dadjokes
- No "Reveal Answer" button, no setup/punchline split (jokes stay single strings as today)
- No "X jokes about TOPIC" subheader either — keep it clean like dadjokes' list

## Voting behavior (localStorage, unchanged contract)

- Storage keys per card: `jf-{slug}-{idx}-vote` ∈ {`up`, `down`, absent}, plus `jf-{slug}-{idx}-base` (seeded once, deterministic per index, range 0–25, so cards don't all show 0).
- Displayed number = `base + (vote==='up' ? 1 : 0) - (vote==='down' ? 1 : 0)`.
- Click thumb-up: toggles up; click thumb-down: toggles down; clicking the opposite thumb switches the vote.
- One inline `<script>` at the bottom wires all cards via `querySelectorAll('.jf-card')` + event listeners on the two thumbs.
- All CSS inline so it survives any WordPress theme.

## What does NOT change

- AI prompt, continuation loop, dedup logic, stop conditions, AI provider routing — untouched.
- Joke template UI in the editor, types, store, sync layer — untouched.
- `featured image: false` for joke posts — unchanged.
- Memory file `mem://features/joke-template.md` — will be updated to reflect the new locked HTML/CSS so future agents don't drift.

## File changes

- `supabase/functions/generate-post/index.ts` — rewrite the `renderJokesHtml(topic, jokes)` function only (≈50 lines).
- `mem://features/joke-template.md` — update the "HTML output" section with the new locked layout.

## Out of scope

- Real cross-visitor vote totals (still localStorage-only).
- Sorting jokes by votes.
- Page header / topic title (WordPress already renders the post H1).
