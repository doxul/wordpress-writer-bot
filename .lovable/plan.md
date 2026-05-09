Findings from the live Halloween page:
- The cycling colors are present in the HTML (`#2D7FF9`, `#F47C7C`, `#F5A623`), but the generated CSS also includes `.jf-card { border:0 !important; }`, which overrides the inline `border-left`, so the visible border disappears.
- Delius is loaded by the WordPress theme, but each joke card is generated with inline `font-family:-apple-system...`, because `bulk-generate` still has its own `default-joke` template without `font_family: 'Delius'`.

Plan:
1. Update joke card rendering in both `generate-post` and `republish-posts` so the shared CSS no longer wipes out the left border. I’ll preserve the randomly selected per-card left border with `!important`-safe styling.
2. Add `font_family: 'Delius'` to the `default-joke` template inside `bulk-generate`, so new bulk jobs pass Delius into `generate-post` even if no saved template override exists.
3. Add a defensive fallback in joke rendering so joke posts default to Delius when no font is supplied, preventing system-font cards from being baked into WordPress again.
4. Redeploy `generate-post`, `bulk-generate`, and `republish-posts`.
5. Verify by checking generated/live HTML output for `data-jf-font="Delius"`, Delius card font-family, and visible `border-left` colors.