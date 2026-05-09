I found the published `fat-jokes` page already has the new HTML, but WordPress is altering it in ways that break the reveal script and spacing:

- The inline script contains `if(reveal&#038;&#038;punch)` instead of `if(reveal&&punch)`, so the Reveal Punchline click handler can fail.
- WordPress inserts `<br />` between the vote button, score, and downvote button, creating too much vertical distance.
- The score is still black, and the container has a gray background that reads like a section-level shadow/background instead of only individual card shadows.

Plan:

1. Update the joke renderer in `supabase/functions/generate-post/index.ts`.
   - Remove the gray background from `.jf-jokes-container`; keep the section transparent/white.
   - Keep shadows only on `.jf-card`.
   - Change the vote column to a compact grid/flex layout with fixed small row gaps.
   - Make the score blue (`#2D7FF9`) so the number is colored.
   - Add CSS rules that hide WordPress-injected `<br>` tags inside `.jf-vote`.
   - Replace the fragile inline `if(reveal&&punch)` script condition with a WordPress-safe nested-if form so it cannot be HTML-entity encoded into broken JavaScript.

2. Apply the same renderer fixes in `supabase/functions/republish-posts/index.ts`.
   - This ensures republishing existing joke posts rewrites them with the corrected HTML/CSS/script.

3. Verify the generated HTML markers locally.
   - Confirm container has no section background.
   - Confirm cards retain `box-shadow`.
   - Confirm `.jf-vote br{display:none}` is present.
   - Confirm score color is blue.
   - Confirm reveal script no longer contains `&&` in the vulnerable condition.

4. After approval and implementation, republish `fat-jokes` from the app so WordPress receives the corrected HTML for that live URL.