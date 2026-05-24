## What I found

The live pages are still rendering old HTML where some joke cards have the **same text as both setup and punchline**:

- Chuck Norris example: `Chuck Norris can divide by zero.` is visible, then hidden again behind **Reveal Punchline**.
- Dark Humor has the same pattern for one-liners like `I have a fear of speed bumps, but I'm slowly getting over it.`

The code still has the root cause in the generator: one-liners are converted into `{ setup: text }`, but `renderJokesHtml()` falls back to `j.punchline || j.setup`, so it creates a fake punchline equal to the setup and always shows the Reveal button.

## Fix plan

1. **Update new joke generation** in `supabase/functions/generate-post/index.ts`
   - In `renderJokesHtml()`, only render the Reveal button when `punchline` exists and is different from `setup`.
   - If there is no real punchline, render the full joke visibly with no Reveal button.
   - Also stop converting empty object punchlines into `punchline: setup` in parser paths.

2. **Update republishing/self-heal** in `supabase/functions/republish-posts/index.ts`
   - Detect old broken cards where `setup === punchline`.
   - Re-render those as one-line visible jokes with no Reveal button.
   - Keep true two-part jokes exactly as they are.

3. **Deploy both backend functions**
   - Deploy `generate-post` and `republish-posts` so new posts and republished posts use the corrected logic.

4. **Repair the live WordPress pages**
   - The currently published pages will not change just from code deployment because their HTML is already saved in WordPress.
   - After the fix is deployed, republish these posts from the queue:
     - `dark-humor-jokes`
     - `chuck-norris-jokes`
   - The republish function will rewrite the saved HTML and update WordPress.

## Expected result

- True setup/punchline jokes still show **Reveal Punchline**.
- One-liner jokes/facts show the joke directly and do **not** display a Reveal button with duplicated text.