# Restore the old Shebas Recipes recipe card (Poppins + #CF6272)

## Why the 1,000 posts look different
- **Old posts (like arm roast):** the recipe card uses the Poppins font and #CF6272 pink. Ingredients are smaller rows with thin divider lines. Group names ("For the Roast") are small pink headings. Each direction step has a divider line under it.
- **New posts:** the card got its font and colour from the Recipe template setting, which is Delius and #6767AB purple. The card was also rebuilt as editable WordPress blocks, and that changed the spacing. Ingredients now show as bigger text with no dividers, group names are large dark headings, and steps have no dividers.

## What I'll change
1. **Template setting:** change the Recipe template font from Delius to Poppins and the colour from #6767AB to #CF6272. Every future post on every site using this template will pick this up.
2. **Card styling for future posts:** bring back the old card's look in the recipe card code. That means:
   - no fixed text sizes in the card; all text and heading sizes come from the WordPress theme
   - line height 2em for all text, 3em for all headings
   - ingredient rows with thin grey dividers and pink dots
   - bold pink group names
   - direction steps with a divider under each
   - pink time borders and chips
   
   The editable block structure and the rest of the article stay as they are.
3. **Fix the 1,000 posts (WordPress IDs 24381–25468):** rebuild just the recipe card section of each post with the old styling, Poppins and #CF6272. The article text, FAQs, photos and status stay the same. I'll update the saved copy and push each post to WordPress in small batches.
4. **Check:** take screenshots of a few fixed posts next to the arm roast post to compare them. I'll also count how many posts were updated and how many failed, and retry any failures once.

## Technical notes
- Update `content_templates` row `c1fd82db…`: set `font_family='Poppins'` and `theme_color='#CF6272'`.
- In `generate-post/index.ts`, change the recipe card section styles (ingredients/instructions/group names/headings) to match the old inline styles. The template prompts and layout order stay unchanged.
- One-off repair script: for each post, replace the content between the `<link …fonts.googleapis…>` card start and the end of the card. Rebuild it from the parsed card data in the existing HTML, or apply targeted restyling. Then PUT it to the WordPress REST API using the stored site credentials, with bounded concurrency. Keep a list of failed posts and retry them.
