# Listicle 2027: each product card becomes its own WordPress block

## What changes
Right now a whole Listicle 2027 post is saved as one big chunk of HTML. WordPress opens it as one "Classic" block, so ad plugins can't place ads between products and you can't edit a single product on its own.

New posts will be saved as separate WordPress blocks. They'll look exactly the same as now.

```text
[Custom HTML]  page styles (invisible)
[Paragraph]    intro paragraph 1
[Paragraph]    intro paragraph 2 ...
[Custom HTML]  Cyber Monday deals box (only when deals exist)
[Custom HTML]  filter bar
[Custom HTML]  product card 1  (ribbon, title, image, button, pills, description, pros/cons)
[Custom HTML]  product card 2
...            ad plugins / auto ads can sit between any of these
[Custom HTML]  product card 30
[Custom HTML]  Our Gift Selection Criteria box
[Custom HTML]  filter/countdown script (invisible)
```

- Each product card is one Custom HTML block. In the editor you can move it, delete it, or edit its text, and ads can go between cards.
- The intro paragraphs become normal WordPress Paragraph blocks, so they're editable as usual and ads can sit between them.
- Filters, sorting, search and the countdown keep working even with ads between cards. When you sort or filter, cards move only among their own spots, so ads stay where they are.
- I'm using Custom HTML blocks rather than rebuilding each card from native heading, image and button blocks. Native blocks would let your theme restyle parts of the card and change the current look. Product titles are already WordPress H2s and the descriptions already follow your paragraph settings, so that stays the same.

## Existing posts
I'll also convert the 9 Listicle 2027 posts already on qtpiegifts. Only the post content gets split into blocks; titles, links, images and products stay the same. I'll back up each post first.

## Checks
- A test confirms every product card sits in its own block, and that ad-sized gaps inserted between blocks don't break filters, sort or the countdown.
- I'll compare a before/after screenshot of one converted post to confirm the layout is unchanged.
- I'll confirm in WordPress (raw content) that each post now opens as separate blocks.

## Technical details
- `listicle-2027.ts`: new tested `toBlocks2027(parts)` wraps each part in `<!-- wp:html -->…<!-- /wp:html -->`, and turns intro `<p>`s into `<!-- wp:paragraph -->` blocks.
- `index.ts`: the listicle_2027 branch assembles from that helper instead of one string. Because the `.l27-post` / `.l27-list` wrappers can't span several blocks, drop them, and scope the `.l27-post h2.l27-title` CSS to `.l27-card h2.l27-title`.
- `build2027Script`: find cards via `document.querySelectorAll('.l27-card')`, record each card's original slot (its parent block wrapper), and on sort put cards into those slots in the new order instead of moving them into one list container. Filters hide or show cards in place.
- Repair: re-split the 9 existing posts by string-parsing their saved content (cards are recognisable by `class="l27-card"`), then do a content-only update via the REST API.
