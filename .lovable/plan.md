# Topic check: commercial keywords only

## What changes
When you add or clean up topics, these are now handled automatically:
- **Info sentences rejected** — long statement/news/idea-style lines that aren't shopping keywords, e.g. "aldi is releasing new grocery items and gifts for december", "fun ways to give cash gifts for christmas". Reason shown: "informational, not commercial".
- **Brackets removed** — "gifts for best friend (woman)" becomes "gifts for best friend woman"... rather, the AI rewords it to a clean title like "gifts for female best friend"; if no safe rewording exists, the brackets are simply dropped.
- **"gift(s)" must come before "for"** — "baskets for gifts", "boxes for gifts" are rejected (reason: "gift after for"). "gift baskets for her" stays.
- Commercial keywords like "gifts for men", "gift baskets for mom", "best gifts for teachers" are kept as before.

## Technical details
- `topic-rules.ts` (local, tested):
  - `stripBrackets`: remove `(...)` content markers, keep inner words; flag for AI reword.
  - `giftAfterFor`: reject when "for gift(s)" appears and no "gift(s)" precedes "for".
  - `looksInformational`: reject on info patterns — leading verbs/statements ("is releasing", "ways to", "ideas on how", "what/when/where", news verbs like announces/launches/releasing), or > 8 words without a commercial head (gift/gifts/best/top + product noun). Borderline long lines go to AI instead of being auto-rejected.
- `topic-decisions.ts` / DeepSeek prompt: add explicit "commercial intent only (Amazon affiliate gift guides)" verdict; examples from this message; informational → reject with reason.
- Tests: each of the five user examples, plus keep-cases ("gift baskets for her", "gifts for dogs birthday", "gifts for stepdads") so nothing valid is lost.
- Deploy `topic-quality`. Already-added topics are not touched unless you run Clean up.
