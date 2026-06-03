## Goal

For the **net-worth article template only**, emit the final post as multiple **Gutenberg blocks** instead of one giant HTML blob, so WordPress auto-ads (and other block-level plugins) can inject between sections. **No visual change** — every inline style, color, padding, SVG, and order stays exactly as it is today.

## What changes (file: `supabase/functions/generate-post/index.ts`)

Right now, for `template.type === 'article'`, the assembled `fullContent` is wrapped in a single outer `<div style="color: #2d3748">…</div>` and saved as `content` (lines ~8635–8637). WordPress treats that whole thing as one **classic / freeform** block, so plugins can't target inner paragraphs.

I'll add a small block-emitter that runs **only for the article template, only at the very end** of assembly (just before the final sanitizer runs), and converts the already-built `fullContent` into a sequence of blocks. Reuse the existing helpers at lines 3268–3303 (`wpHeading`, `wpParagraph`, `wpHtml`, `wpList`).

### Block mapping (preserving current order)

| Current section (in `fullContent`) | Becomes |
|---|---|
| Google Font `<link>` (when present) | `wp:html` (single block) |
| Estimated Net Worth box (styled div) | `wp:html` (single block, untouched) |
| **Intro section** (`introSectionContent` wrapped in a margin div) | Split: each top-level `<p>` → `wp:paragraph`; any `<h2>/<h3>` → `wp:heading`; any `<ul>/<ol>` → `wp:list`. The wrapper `<div style="margin: 0 0 30px 0;">` is dropped — the existing 30px bottom margin is recreated by adding `style="margin-bottom:30px"` to the **last** emitted paragraph so spacing is identical. |
| **At a Glance** (`<h2>` header + styled table div) | **One** `wp:html` block containing the heading + table div together (kept as one unit because heading/table share rounded-corner borders). |
| **Profiles** (styled border div with social icons) | **One** `wp:html` block (kept as one unit — the gradient/border is one card). |
| **Article body** (`articleContent`) | Parsed and split: every `<h2>`/`<h3>` → `wp:heading` (with original inline styles preserved); each `<p>` → `wp:paragraph` (`color:#2d3748` added inline so the look matches the dropped outer wrapper); `<ul>`/`<ol>` → `wp:list`; any inline `<table>`, `<blockquote>`, raw `<div>` → `wp:html` (so layout-critical chunks stay together). |
| YouTube embed (`youtubeContent`) | `wp:html` (single block) |
| FAQ `<h2>` "Frequently Asked Questions…" | `wp:heading` |
| FAQ body (`section2Content`) | Same splitter as article body — each question heading → `wp:heading`, each answer `<p>` → `wp:paragraph`. |

### Outer wrapper

Drop the outer `<div style="color: #2d3748">…</div>` (it forces the whole post into one block). The `#2d3748` text color is re-applied **per block** by:
- adding `color:#2d3748` inline to every `wp:paragraph` and `wp:heading` emitted from `articleContent` / `section2Content` (body sections that previously inherited from the wrapper).
- All other sections (net-worth box, At-a-Glance, Profiles, intro) already have explicit inline `color:` on their text and don't need it.

### Splitter (small, tolerant)

Add a helper `splitHtmlToBlocks(html, { defaultColor })` near the existing block helpers (~line 3303):

1. Strip leading/trailing whitespace.
2. Walk top-level siblings using a forgiving regex tokenizer (`<h[23][^>]*>…</h[23]>`, `<p[^>]*>…</p>`, `<ul[^>]*>…</ul>`, `<ol[^>]*>…</ol>`, anything else → `wp:html`).
3. For headings: extract inner text + existing inline `style="…"` and emit `wpHeading(level, inner, style)`.
4. For paragraphs: same, with `wpParagraph(inner, style)`. If the original `<p>` has no `color:` and `defaultColor` is set, append `color:#2d3748` to its style.
5. Lists: emit `wpList(tag, items, ordered, listStyle)` reusing the existing helper.
6. Unrecognized chunks (table cards, raw divs, embeds): emit as `wpHtml(chunk)` so they stay intact.

### Where it plugs in

Just after line 8629 (after FAQ append) and **before** the wrapper `<div style="color: #2d3748">` is created (line 8635), branch:

```ts
if (template.type === 'article') {
  content = assembleArticleAsBlocks({
    fontLink, netWorthBoxHtml, introSectionContent,
    glanceHtml, profilesHtml, articleContent, youtubeContent,
    faqHeadingHtml, section2Content,
  });
} else {
  content = `<div style="color: #2d3748">\n${fullContent}\n</div>`;
}
```

To make this clean, the section strings (`fontLink`, `netWorthBoxHtml`, `glanceHtml`, `profilesHtml`, `faqHeadingHtml`) will be captured into local variables at the same lines where they're currently appended to `fullContent`, instead of being string-concatenated immediately. `fullContent` is still built in parallel so any non-article template path is unchanged.

### Final sanitizer compatibility

The end-of-pipeline sanitizer (lines 8639–8716) runs regex over `content`. Block delimiters are HTML comments (`<!-- wp:* -->`), so all existing sanitizer regexes (At-a-Glance row replace, `$NNNNN` → "$N Million", net-worth figure normalization, earnings-section heading split on `<h[23]>`) continue to work without modification. I'll verify by running the existing regex patterns mentally against the new block-wrapped output — none of them anchor on `<div style="color:`.

## Out of scope

- **Listicle, Recipe, Info List, Joke, Fashion News** templates: unchanged.
- No prompt, AI call, bio cascade, image search, or At-a-Glance data changes.
- No CSS/layout/color/font/spacing changes — pixel-identical render.
- No changes to publishing path in `bulk-generate` / `publish-post`.

## Verification

1. Generate one net-worth post (e.g. "tom cruise net worth") and open in WP Block Editor:
   - Net Worth box, At a Glance card, and Profiles card each show as their own **HTML** block.
   - Intro is a stack of **Paragraph** blocks.
   - Article body has individual **Heading** and **Paragraph** blocks.
   - FAQ heading is a **Heading** block; each Q&A is its own **Paragraph**.
2. View the same post on the live site — visual output should be identical to a current post (compare side-by-side screenshots vs `tom-cruise-net-worth/`).
3. Confirm an auto-ad plugin (e.g. AdSense Auto Ads) can target `wp:paragraph` blocks between sections.
4. Re-check that the final sanitizer logs still report `normalized net-worth figures to $X; skipped N earnings/salary section(s)`.
