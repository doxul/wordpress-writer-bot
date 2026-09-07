# Stop real actors being treated as fictional characters

## What went wrong

Both posts were written as if the subject were a character, not a person. Keanu Reeves' fact box shows "Appears In: John Wick" and "First Appearance", and because the character path skips the money step entirely, the article says no verified net worth figure exists.

The cause is in the subject check that runs before writing. It performs two free encyclopedia searches: the plain name, and the name plus "fictional character". The second search returns character pages that merely *mention* the actor, and those results are accepted because the actor's name appears in the result snippet:

- "Keanu Reeves" + fictional character → **John Wick (character)** ("...portrayed by Keanu Reeves")
- "Pamela Anderson" + fictional character → **C. J. Parker** ("...Portrayed by Pamela Anderson")

The picker then deliberately *prefers* a page whose title contains "(character)", so the actor is replaced by the character page. That page's encyclopedia record says "fictional human", which sets the certainty to maximum — and the "real human" override only applies below maximum certainty, so nothing can rescue it.

## The fix

**1. A character page only counts when it is the subject, never when it merely mentions the subject.**
The title of the character page must actually match the entered name (Enid Sinclair → "Enid Sinclair", John Wick → "John Wick (character)"). A page titled after a different character, whose only link to the query is a "portrayed by <name>" mention in the snippet, is discarded. The alias signal that lets a stage-name page match (Les Twins for the Bourgeois brothers) is kept, but it can no longer be satisfied by a "portrayed by" or "played by" mention.

**2. The plain-name page wins when it is a real person.**
If the plain search returns a page for the entered name whose record is a real human, that decides the subject — the "fictional character" search is not allowed to override it. This alone protects every well-known actor, musician and athlete.

**3. The real-human override always wins.**
Today it is skipped when the fiction certainty is maximum. Since a real person's own record is the strongest evidence there is, a real-human record on the chosen page clears the fiction flag unconditionally.

**4. Keep character detection working.**
John Wick, Enid Sinclair and Kenny McCormick all still resolve, because for those names the character page title matches the name itself. The film/series title-character rule and the fiction text signals stay as they are.

## Repairing the two posts

Redeploy, then regenerate Keanu Reeves and Pamela Anderson in place at the same URLs and confirm: real-person fact box (full name, date of birth, spouse, family), a real net worth figure sourced from the free pass, no "Appears In" or "First Appearance" rows, and no wording about a fictional character.

## Technical notes

- `supabase/functions/generate-post/index.ts`, `classifySubject` (~5258-5300):
  - Split `hits` back into plain-search results and character-search results. Keep the current token/snippet matching for plain results; for character-search results require `normName(title)` to equal, or start with, `normName(name)` before they can be `chosen`.
  - Strip "portrayed/played/voiced by" clauses from the snippet before the token match, so a cast mention cannot satisfy it.
  - Only set the `(character)`-title fiction flag (5304) when the title matches the name by the same rule.
  - Make the `p31.includes('Q5')` override at 5377 unconditional (drop `&& out.confidence < 1`), and skip the alias assignment at 5303 when the chosen page is a real human.
  - Add a log line naming which search produced the chosen page, so a future misclassification is one query away.
- Bump `BUILD_TAG` (line 4) and redeploy `generate-post`. No template, prompt, schema or WordPress-layout changes.
