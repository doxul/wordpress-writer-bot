# Title-Case the Net Worth “At A Glance” Heading

## Confirmed issue
The published DeVante Parker page currently contains this heading in its HTML:

```html
<h2>devante parker at a Glance</h2>
```

The Net Worth generator builds this heading from the raw topic-derived celebrity name. It does not apply capitalization to the heading, although nearby table values have separate title-case normalization.

## Change
- Update only the Net Worth article generation path so every word in this heading begins with a capital letter.
- The generated HTML will use this format:

```html
<h2>Devante Parker At A Glance</h2>
```

- Apply the rule to the celebrity name and to every word in “At A Glance.”
- Keep the heading element, inline styling, table, template prompts, content layout, and all other generation logic unchanged.
- Apply this only to future generated posts, as requested. Do not modify or republish the existing DeVante Parker article.

## Verification
- Check representative lowercase and mixed-case topic inputs to confirm the emitted heading is title-cased in the HTML.
- Confirm the function deploys successfully and review the current build diagnostics.

## Technical detail
The change will be limited to the `glanceHtml` heading assembly in the Net Worth article path of `generate-post`, using deterministic capitalization rather than asking the AI to format the heading.
