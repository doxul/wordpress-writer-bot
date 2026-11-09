# 3-Best-Products listicle: layout clean-up

Applies only to the "Listicle Template with 3 Best Products". The original 10-product listicle and every other template stay unchanged.

## Changes
1. **Remove AI lead-in lines** from the intro, such as "Here are the two intro paragraphs:" or "Here are two intro paragraphs on gift ideas for…". Any opening line that starts "Here are/Here is…" and ends with a colon is removed before the post is assembled.
2. **Headline** for the top section becomes exactly "Our Top 3 Picks".
3. **No pink border** on the "Best Overall" card. It gets the same light border as the other two cards, and its pink badge stays.
4. **Hover grow to 105%**: each of the 3 top-pick cards and every product photo in the numbered list grows smoothly when the mouse is over it.
5. **Only the "Buy on Amazon" buttons link to Amazon.** Product titles and photos in the top-3 cards and in the numbered list become plain, unlinked text and images. Buttons keep the affiliate tag.
6. **Center** the product photo and the "Buy on Amazon" button in every numbered-list item, including on phones.
7. **Pros/Cons spacing**: before building, I'll read the line height machinerywise.com uses for its headings and list text from the site's stylesheet. The Pros/Cons headings and items will use those same values.

## Check
- Update the tests for this template so they cover: no Amazon links on titles or images, the new headline, no lead-in line, and no border on Best Overall.
- Publish 1 private test post on browensgifts.com and check how it looks.

## Technical details
- File `supabase/functions/generate-post/listicle-top3.ts`:
  - Add a `stripIntroPreamble()` helper and call it on the intro inside the top3 branch of `index.ts`.
  - Remove the `<a>` wrappers around titles and images.
  - Add a scoped `<style>` block with `.top3-card` and `.top3-img` classes, using `transition: transform .2s` and `:hover{transform:scale(1.05)}`.
  - Set `display:block;margin:0 auto` on the image wrapper and the button.
- Redeploy `generate-post`.
