# Joke Template — Multi-Source Sourced Jokes Pipeline

## Goal
Replace the current "AI invents jokes" approach with a real-world joke harvester. For each topic we pull from **Searlo (Google web search) + Reddit in parallel**, then use AI to clean, dedupe, and quality-filter, then render the maximum possible number of jokes in **one** post using the existing locked layout (Delius font, cycling blue/red/orange borders, dadjokes-style cards).

Reddit is **always on** — not optional.

## Sources (run in parallel)

### 1. Searlo (Google web search)
Reuse existing `fetchSearloWeb()` and SEARLO_API_KEY in `generate-post`. Run ~5 queries in parallel:
- `best {topic}`
- `funny {topic}`
- `{topic} one liners`
- `{topic} short`
- `top {topic} reddit` (catches reddit threads via Google index too)

Take top 20 result URLs, fetch the pages with the existing fetch+strip helpers, extract candidate joke blocks (Q&A patterns, numbered lists, short paragraphs).

### 2. Reddit (always on)
Public JSON endpoints, no auth, custom `User-Agent`. Hit in parallel:
- `/r/Jokes/search.json?q={topic}&restrict_sr=1&sort=top&limit=100`
- `/r/cleanjokes/search.json?q={topic}&restrict_sr=1&sort=top&limit=100`
- `/r/dadjokes/search.json?q={topic}&restrict_sr=1&sort=top&limit=100`
- `/r/{topic}jokes/top.json?limit=100&t=all` (e.g. `/r/halloweenjokes`) — best-effort, ignore 404
- For broad topics also: `/r/Jokes/top.json?t=year&limit=100`

For each post, take `title` (setup) + `selftext` (punchline). Skip flagged NSFW unless template explicitly opts in.

### 3. Pool
Combine into one raw candidate pool — typically 200–500 jokes per topic.

## AI cleanup + dedupe (single batched call)

One Lovable AI call using `google/gemini-2.5-flash` with structured output:

```
input: raw candidates (truncated to ~30k chars)
task:
  - remove duplicates (semantic, not just string)
  - strip ads, "read more", URLs, usernames, emojis-only lines
  - normalize to {setup, punchline} when possible, else single-line
  - drop low-quality, broken, off-topic, or NSFW (unless allowed)
  - keep ALL remaining quality jokes (no artificial cap)
  - order best-first
output schema: { jokes: [{ setup: string, punchline?: string }] }
```

If the candidate pool is huge (>30k chars), chunk into 2 parallel AI calls and merge + run a final dedupe pass.

## Render (LOCKED — no changes)
Pass the full deduped jokes array straight into the existing joke renderer:
- Same Delius font default
- Same cycling blue (#2D7FF9) / red (#F47C7C) / orange (#F5A623) left border
- Same dadjokes-style card markup
- Same localStorage vote buttons
- **No layout, CSS, or prompt-shape changes**

The existing 50-per-round loop becomes "render all collected jokes" — so a Christmas post might end up with 120+ unique jokes instead of 50.

## Code changes

### `supabase/functions/generate-post/index.ts`
1. New helpers (added near existing Searlo helpers):
   - `fetchRedditJokes(topic): Promise<RawJoke[]>` — parallel calls to the subs above with `User-Agent: 'thejokefactory/1.0'`, 8s timeout each.
   - `fetchSearloJokes(topic): Promise<RawJoke[]>` — runs the 5 queries in parallel, fetches result pages in parallel (cap 20 pages, 5s each), extracts candidate text.
   - `harvestJokes(topic): Promise<RawJoke[]>` — `Promise.all([fetchSearloJokes, fetchRedditJokes])`, flatten + crude pre-dedupe by lowercased trimmed text.
   - `cleanAndDedupeJokes(raw, topic): Promise<{setup,punchline?}[]>` — Lovable AI Gateway call with structured output; chunks if oversized.
2. Replace the joke generation branch: when `template.type === 'joke'`, call `harvest → clean → render` instead of the current loop. Remove the per-round AI joke invention path for this template.
3. Wrap the whole pipeline in a 35s soft budget so we always stay under the 50s edge limit; if budget runs out, render whatever we have so far.

### `supabase/functions/bulk-generate/index.ts`
- No logic changes — it still calls `generate-post`. The new pipeline runs server-side automatically.

### `supabase/functions/republish-posts/index.ts`
- No logic change to joke harvesting (republish reuses stored content). Optional: add a "regenerate jokes from sources" flag later if wanted.

### Database / template config
- No schema migration required.
- No new fields required (Reddit is always on, no cap to expose).
- Joke template stays LOCKED: layout, prompts, fonts, borders all untouched.

## Performance & cost budget
- Searlo: 5 queries + ≤20 page fetches, all parallel ≈ 6–10s
- Reddit: 4–5 JSON calls in parallel ≈ 1–2s
- AI dedupe: 1 (or 2) Gemini Flash calls ≈ 3–6s
- Total added latency per post: ~10–18s, well under the 50s limit
- Cost per post: ~1 Gemini Flash call (~$0.001–0.003) + existing Searlo quota

## Risks
- Reddit may rate-limit on bursty bulk runs. Mitigation: 1 request per sub per post, custom UA, treat any 429/503 as soft-fail and continue with Searlo only.
- Some topics (e.g. very niche) yield few Reddit hits. Searlo carries the load in those cases.
- AI may over-filter on edgy topics. The prompt explicitly says "keep all quality jokes, only drop true duplicates / NSFW / broken".

## What stays LOCKED (per project memory)
- Joke card HTML/CSS — Delius, cycling borders, dadjokes layout
- localStorage vote behavior
- Final render prompt structure
- All other templates (Listicle, Article, Recipe, Info List)
