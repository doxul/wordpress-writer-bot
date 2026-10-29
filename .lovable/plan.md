# Add divider lines to the Miso Salmon recipe card (Seal Beach Food Tours)

## What is wrong now
On https://sealbeachfoodtours.com/miso-salmon-recipe/ the ingredient rows and direction steps sit in a plain stack with no lines between them, so the card looks cramped and hard to scan. This is the older card style, before the divider fix used on Shebas Recipes.

## What I will change (this one post only)
- Add a thin light-grey line (the card's existing #E8E8E8 grey) under every ingredient row.
- Add the same thin line under every direction step.
- Add a little space above and below each row so the line does not touch the text, and remove the old gap between rows so spacing stays even.
- No line under the last row of each list, so it does not double up with the box border.

## What stays exactly the same
- Font (Poppins), text sizes, line height, colours, teal dots and step numbers, photo, article text, FAQs, post status.

## How
1. Pull the post's raw content from WordPress through the site's saved connection.
2. Change only the style on the ingredient and direction rows inside the recipe card.
3. Save it back to WordPress and update the saved copy in the app.
4. Take a screenshot of the card before and after to confirm.

## Technical details
- Each `div[role=listitem]` inside the Ingredients and Directions blocks gets `padding:8px 0;border-bottom:1px solid #E8E8E8`; the parent `div[role=list]` changes `gap:8px` to `gap:0`; the last item per list gets `border-bottom:none`.
- `line-height:1.6` and all font settings are left untouched.
- The generator template is not changed (templates are locked); afterwards I can tell you how many other Seal Beach posts use this same no-divider card if you want them fixed too.
