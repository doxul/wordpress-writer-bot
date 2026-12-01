# Listicle 2027: more pros/cons + lower input tokens

## Why it was 2 pros / 1 con
You never asked for that limit. It came from the instruction I wrote for the small writer ("write two concise factual pros and one limitation"), and the reader that collects its answer also keeps no more than 3 items per list. Both will change.

## What changes

1. **3–4 pros and 2–3 cons per product**
   - The small writer is asked for 3–4 pros and 2–3 cons, all based on the Amazon facts. If a weakness isn't known, a con tells the reader what to check instead of making something up.
   - Each list keeps up to 4 pros and 3 cons. A product with fewer than 3 pros or fewer than 2 cons gets one targeted fix, the same way other weak sections are fixed now.
   - Its answer space is raised so the longer lists aren't cut off.

2. **Shorter facts for the small writer.** It gets a short fact summary (about 250 characters: brand, item type, 3–4 key features) instead of the full 450-character sheet. The description writer still gets the full sheet. The summary is a bit longer than first suggested because it now has to support more pros and cons.

3. **Shorter Amazon titles in prompts.** Keyword-stuffed titles are cleaned and cut to about 90 characters before they go into any prompt. The full title stays saved for name checks and the product card.

4. **Larger groups: 6 → 10 products per request.** With 30 products, each post sends 6 requests instead of 10, so the instructions are repeated less often. Answer limits go up to match. If a group's answer comes back incomplete, only the missing products are redone.

5. **Compact list instead of JSON.** Products are sent as plain lines like `[#12] Short title | facts`, not quoted JSON. The small writer still answers in JSON, so reading its answer works as before.

## Checking it
- Run a private test of 5 posts on QTPie with Economy Turbo and compare with the earlier posts: input tokens per post, pros/cons counts, description quality, and how often fixes were needed.
- If quality drops (for example missing items in groups of 10), go back to 8 per group and run the test again before switching it on for everyone.

## What doesn't change
The layout, the description instructions, the product picks, the 5-product minimum, and every other template. Saved jobs and paid batch results are never charged again.

## Technical details
- `generate-post/listicle-economy.ts`: `ECONOMY_CHUNK` 6→10; `economyPrompts` adds an optional `briefFacts` per item and uses delimited lines; the structured prompt asks for 3–4 pros / 2–3 cons and the JSON example shows that shape; parser `strings()` limits are pros ≤4, cons ≤3; `l27BatchPrompt`/`economyModel` max_tokens: prose ~3000, structured ~2600.
- New tested helpers: `promptTitle(title)` (uses `cleanAmazonTitle`, ≤90 chars at a word break) and `briefFactSheet(product)` (≤250 chars).
- `generate-post/index.ts` (lines ~1491, ~1524, ~15473): pass the short title and both fact sheets; extend the reject/repair check to `pros<3 || cons<2` → structured repair (`kind 's'`).
- Tests in `listicle-economy_test.ts`: chunking 30→3 groups; delimited format has no JSON keys; parser keeps 4 pros / 3 cons; title is trimmed to ≤90 chars; short facts ≤250 chars; too few pros/cons sends the product to repair.
- Deploy `generate-post` and `bulk-generate`; add one AGENTS.md rule.
