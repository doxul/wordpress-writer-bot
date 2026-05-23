The retry failed because the previous fix still used `LawnAndGarden`, and the live Amazon PA-API response confirms that this account/locale rejects it as invalid. The failures are still category-validation failures first, with some throttling noise afterward from repeated retries.

Plan:

1. Correct the garden/outdoor mapping
- Change garden, gardening, plant, patio, lawn, backyard, greenhouse, succulent, and outdoor topics to use `GardenAndOutdoor`, not `LawnAndGarden`.
- Remove `LawnAndGarden` from the valid SearchIndex whitelist so it can never be sent again.

2. Add runtime recovery for Amazon validation errors
- If Amazon returns `InvalidParameterValue` for `SearchIndex`, immediately retry that same query once with `SearchIndex: All`.
- This prevents one bad/mismatched category value from causing a 0-product pool and failing the whole topic.

3. Improve logging so the next diagnosis is clear
- Log when a SearchIndex is rejected by Amazon and when the query is retried with `All`.
- Keep existing listicle safety logging unchanged.

4. Deploy and verify
- Deploy only `generate-post`.
- Check new logs to confirm no request sends `LawnAndGarden` and garden/outdoor failed topics either use `GardenAndOutdoor` or fallback to `All` successfully.

Untouched:
- Listicle templates, prompts, layout, Mistral/token optimization, retry/auto-pause rules, and database schema.