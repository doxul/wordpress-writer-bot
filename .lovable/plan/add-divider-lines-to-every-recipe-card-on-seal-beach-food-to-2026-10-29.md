# Add divider lines to every recipe card on Seal Beach Food Tours

## What is wrong now
On recipe posts like https://sealbeachfoodtours.com/miso-salmon-recipe/ the ingredient rows and direction steps sit in a plain stack with no lines between them, so the card looks cramped and hard to scan.

## What I will change (all posts on the site)
- Add a thin light-grey line (the card's existing grey) under every ingredient row.
- Add the same thin line under every direction step.
- Add a little space above and below each row so the line does not touch the text, and remove the old gap between rows so spacing stays even.
- Posts that already have divider lines, or have no recipe card, are skipped.

## What stays exactly the same
- Font, text sizes, line height, colours, dots and step numbers, photos, article text, FAQs, post status (published, scheduled, private, draft all keep their status).

## Steps
1. List every post on Seal Beach Food Tours from WordPress and count how many have the no-divider recipe card.
2. Fix one post (Miso Salmon) first and screenshot before/after to confirm the look.
3. Fix the rest in batches, changing only the row styles inside the recipe card.
4. Update the saved copies in the app to match.
5. Report how many were fixed, skipped, or failed, plus screenshots of a few.

## Technical details
- Inside the Ingredients and Directions blocks: each `div[role=listitem]` gets `padding:8px 0;border-bottom:1px solid <card border colour>`; the parent `div[role=list]` `gap:8px` becomes `gap:0`.
- `line-height` and all font settings untouched; matched by exact string replacement so nothing else in the post changes.
- Uses the site's saved WordPress connection; no generator template changes for Seal Beach unless you ask (future posts already get dividers from the earlier fix).
