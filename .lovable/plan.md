# Can Mistral's built-in web search replace Searlo?

## Short answer

Only partly. Mistral's web search is a **tool the model uses for itself** — it returns a written answer with citation links. Our pipeline does not want an answer; it wants the **raw search result list (title, snippet, URL)**, which it then reuses for four different jobs. Two of those jobs cannot be done with Mistral web search at all.

## What we use Searlo's raw results for today

1. **Fact extraction** — net worth figure, date of birth, spouse/children/parents. Mistral web search *could* do this.
2. **Research grounding** — we take the result URLs, fetch those pages ourselves, and feed the scraped text to the writer. Mistral returns citations but not usable page text — we would still need to fetch each URL.
3. **Featured image search** — the image selector runs its own image queries and needs actual image URLs and dimensions. Mistral web search returns no image results. **Cannot be replaced.**
4. **Social profile lookup** — needs the actual instagram/tiktok/x links. Doable but weaker, since the model summarises instead of listing links.

There is also a hard practical limit: the whole generation runs inside a function with a 50-second ceiling. Mistral's search runs as an agent loop (search → read → reason), which is slower per call than one direct search request, and slower is exactly what this pipeline cannot absorb.

## Cost

- Mistral's premium web search tool is listed at **$30 per 1,000 calls** ($0.03 a call), *plus* the extra input tokens the fetched pages add to the model prompt — which in our case is the dominant cost, not the search fee.
- Our current run is ~10.5 Searlo credits per post. If Mistral web search replaced only the fact-extraction calls (roughly 4–6 of those 10.5), that is ~$0.15 per post in search fees alone, before the added tokens.
- A Pro/Studio subscription is not required to use the tool; it is billed per call on the standard API. Buying Pro does not make it cheaper.
- Exact per-call price and whether the cheaper non-premium tier is available on this account need confirming against the account's own billing page before committing.

## Recommendation

Keep Searlo as the search layer. It is cheap per call, returns raw results, and is the only one of the two that can serve the image search. If you want to test Mistral web search, test it **only on the fact-extraction step** (net worth + At A Glance fields), where accuracy matters most and the volume is smallest, and compare it against the same topics run through Searlo.

## Proposed test (only if you want it)

1. Add a hidden per-run switch, `research_engine = 'searlo' | 'mistral'`, on the bulk job — default `searlo`, nothing changes unless it is turned on.
2. In `generate-post`, wrap only `generateWithSearlo` (the fact-extraction path) so that with `mistral` it calls the Mistral conversations API with the `web_search` tool instead, and records the call count in a new `mistral_search_calls` column next to `searlo_calls`.
3. Leave untouched: `gatherArticleResearch` (page scraping), the featured-image selector, the bio cascade order, the social lookup, and every template/prompt.
4. Run the same 11 topics both ways and compare: At A Glance fill rate, net-worth accuracy, seconds per post, and total USD (search fees + tokens).
5. Decide from the numbers. If the fill rate is not clearly better, keep Searlo everywhere.

## Technical notes

- Endpoint: `POST /v1/conversations` with `tools: [{ type: 'web_search' }]` (or `web_search_premium`), reusing the existing `MISTRAL_API_KEY`; the reply carries `tool_reference` chunks with the source URLs.
- Per-call accounting must go through the same `bumpSearloApiCall`-style counter so the cost report in Bulk Job History stays truthful.
- The 50s function limit means the Mistral path needs its own abort timeout (~10s) with a fall back to Searlo, so a slow agent loop can never fail a post.

## Locked behaviour that does not change

Templates and prompts, the six-heading Net Worth layout, the bio cascade order (Wikipedia → IMDb → FamousBirthdays → Bing/DDG/Yahoo → Searlo last), and the hot-link featured-image strategy.
