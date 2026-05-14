## Goal

New template type **`fashion_news`** that:
1. Reads RSS feeds from major fashion publications (defaults + user-editable list).
2. Picks the N newest items not yet published.
3. Sends each to Mistral with an editorial/opinion-spin rewrite prompt.
4. Publishes to WordPress using the original RSS thumbnail as featured image and a "Source: [Publication]" link at the bottom.

Existing locked templates (Listicle, Article, Recipe, Info List, Joke) are NOT touched.

## Default RSS feeds

Shipped as defaults, fully editable in template settings:

- Vogue — `https://www.vogue.com/feed/rss`
- Harper's Bazaar — `https://www.harpersbazaar.com/rss/all.xml/`
- Elle — `https://www.elle.com/rss/all.xml/`
- WWD — `https://wwd.com/feed/`
- Business of Fashion — `https://www.businessoffashion.com/arc/outboundfeeds/rss/`
- The Guardian Fashion — `https://www.theguardian.com/fashion/rss`
- NYT Style — `https://rss.nytimes.com/services/xml/rss/nyt/FashionandStyle.xml`
- Hypebeast Fashion — `https://hypebeast.com/fashion/feed`
- Dazed Fashion — `https://www.dazeddigital.com/rss`

## Database changes

Migration:
1. Update `content_templates.type` allowed set in app code (no DB constraint exists). Add new column **`rss_feeds jsonb DEFAULT '[]'`** to `content_templates`.
2. Add **`rewrite_prompt text`** column to `content_templates` (separate from existing prompt fields, used only by this template).
3. New table **`processed_rss_items`** to dedupe across runs:
   ```
   id uuid pk, user_id uuid, template_id uuid, item_guid text,
   item_url text, processed_at timestamptz default now(),
   unique(user_id, template_id, item_guid)
   ```
   With permissive authenticated RLS matching other tables.
4. Update the `posts.ai_provider` check constraint only if needed (mistral already allowed — no change).

## Edge Function: `fashion-news-generate`

New function `supabase/functions/fashion-news-generate/index.ts`, `verify_jwt = false`.

Input: `{ templateId, siteId, count, autoPublish }`.

Pipeline:
1. Load template (rss_feeds, rewrite_prompt, item_count).
2. Fetch all feeds in parallel (`Promise.all`, 8s timeout each, skip failures).
3. Parse RSS/Atom XML with a small inline parser (no external SDK — Deno `DOMParser` from `deno-dom`). Extract: title, link, description, pubDate, guid, thumbnail (`media:content`, `media:thumbnail`, `enclosure`, or first `<img>` in description), source name (feed `<title>`).
4. Sort items by pubDate desc, filter out any GUID/URL already in `processed_rss_items` for this template.
5. Take top `count` items.
6. For each item (sequential to respect Mistral rate limits, with `Promise.allSettled` if parallelizable within 50s budget):
   - Call Mistral via existing pattern in `generate-post` (uses `MISTRAL_API_KEY`, model `mistral-large-latest`).
   - Rewrite prompt (default, editable per template):
     ```
     You are an opinionated fashion editor. Rewrite the following news article in your own editorial voice with added commentary, cultural context, and a clear opinion. 600–900 words, SEO-friendly H2 subheadings, engaging intro hook, strong closing take. Do NOT copy sentences verbatim. Output clean HTML (no <html>/<body>).
     
     Original title: {title}
     Original source: {source}
     Original URL: {url}
     Original content: {description}
     ```
   - Generate a punchy SEO title (separate short Mistral call or ask in same JSON response).
   - Build final HTML: rewritten body + featured image embed (if any) + footer:
     `<p><em>Source: <a href="{url}" rel="nofollow noopener" target="_blank">{source}</a></em></p>`
7. Insert into `posts` (status `ready` or `published`), record GUID in `processed_rss_items`, optionally call existing publish flow if `autoPublish`.

50s budget: parallelize feed fetch + parse, sequential Mistral calls capped at `count <= 5` per invocation. Larger counts: function returns after first batch; bulk-generate–style continuation can be added later.

## Frontend changes

1. **`src/types/index.ts`**: extend `ContentTemplate.type` union with `'fashion_news'`; add optional `rssFeeds: string[]` and `rewritePrompt?: string`.
2. **`src/components/templates/Templates.tsx`**: add `fashion_news` to `typeColors` (e.g. pink/rose tone).
3. **`src/components/templates/TemplateEditor.tsx`**: when type is `fashion_news`, show:
   - RSS feeds textarea (one URL per line, prefilled with defaults on creation).
   - Rewrite prompt textarea (prefilled with default editorial prompt).
   - Item count slider (1–10, default 5).
   - Hide listicle/recipe/joke-specific fields.
4. **`src/components/generate/GenerateForm.tsx`**: when selected template is `fashion_news`, hide topic input, show "Pull latest N articles" button that invokes `fashion-news-generate` with `count = template.itemCount`.
5. **`src/stores/appStore.ts`**: map new columns to/from snake_case (`rss_feeds`, `rewrite_prompt`).

## Bulk generation

Out of scope for v1. Bulk-generate flow is for topic-driven templates; fashion news is RSS-driven. A separate "auto-pull every N hours" cron can be added in a follow-up.

## Verification

1. Create a Fashion News template (defaults preloaded). Save.
2. From Generate page, click "Pull latest 5". Function logs show: feeds fetched, items found, dedupe applied, Mistral rewrites, posts inserted.
3. Re-run immediately — same 5 items skipped (dedupe works).
4. Open one post in WordPress preview: rewritten editorial body + featured image + "Source: Vogue" link at bottom.

## Out of scope

- Modifying any existing template.
- Auto-scheduling cron (follow-up).
- Image generation (we reuse RSS thumbnails per your choice).
- Multi-language rewriting.

## Open question

Should the function be invokable from **bulk generation history** UI (so each "run" is logged like other bulk jobs), or just a one-click button on the Generate page for v1? Default plan: one-click button only.
