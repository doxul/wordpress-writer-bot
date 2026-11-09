# 3-best-products listicle: button colour, age filter, simpler product layout

## 1. Button colour #284D8E
Save #284D8E as the Amazon button colour in the 3-best-products template, so every new post (and the in-place rewrite job) uses it. A colour picked on the Bulk page still overrides it for that run.

## 2. Why product 9 ("Bubble Lawn Mower") appeared
Amazon's search for "gift ideas for 19 year old boy" returned a toddler bubble toy, and we keep Amazon's order. The existing filter only removes products for the wrong gender, not the wrong age.

Fix: add an age check. When the topic names a teen or adult (e.g. "19 year old", "dad", "grandpa", "men", "college"), drop Amazon products whose name signals babies, toddlers or young kids (toddler, baby, infant, kids, "ages 3+", bubble machine, etc.). The next Amazon result fills the slot. Topics about kids are left alone.

## 3. New product layout (each of the 10 products)
```text
Product name
Photo
[Buy on Amazon]
One paragraph, 3-4 lines (~50-70 words)
Pros: list
Cons: list
```
The short line and the longer 2-3 paragraph description are removed; the writer is asked for one single paragraph per product instead. A new "Product Description Prompt" box is added in the 3-best-products template editor (next to the button colour picker), where you can type your own instructions for this paragraph. It uses `{topic}` and `{product}` placeholders. If the box is empty, the built-in prompt is used. Pros/cons rules stay built in so the layout can't break. The Top 3 Picks cards stay unchanged.

## 4. Check
Update the existing tests (layout order, age filter: "19 year old boy" drops "Bubble Lawn Mower for Toddlers", "toddler" topics keep it), deploy, and make one private test post on Browens Gifts.

The rewrite job is still paused after the 5 test posts; those 5 keep the old layout unless you ask me to redo them. The remaining 565 will use the new layout when you say continue.

## Technical
- `listicle-top3.ts`: `buildTop3ProductBlock` renders `paras(desc)` after the button then pros/cons, no `long`; `buildExtrasPrompt` asks for `desc` (one 50-70 word paragraph) + pros/cons; `parseExtras` reads `desc` (fallback `long`). Add `audienceAge(topic)` / `productConflictsAge(title, age)` next to the gender filter, applied before `uniqueCandidates`.
- Template `amazon_button_color` set to `#284D8E` via data update.
