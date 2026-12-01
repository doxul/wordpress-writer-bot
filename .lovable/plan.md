# Bulk run: all 1,243 QTPie Gifts topics on Listicle 2027 batch

## Goal
Generate posts for every QTPie Gifts topic (1,243 confirmed in the app) with the Listicle 2027 template, DeepInfra batch rate and the Economy hybrid (Llama 3.1 8B prose + Llama 3.2 1B structured), then report the exact total tokens and USD cost.

## Steps
1. Pre-check: skip topics that already have a QTPie post (the ~38 made in earlier runs) using the existing duplicate check, so nothing is paid for twice.
2. Small safety run first: 20 topics, check they publish correctly and the cost per post matches the earlier ~$0.0003.
3. Full run: remaining topics in jobs of about 100 topics each (same settings as the 16-post run), started one after another so batch windows never overlap or get rebilled.
4. Monitor: watch for failed topics, repair batches and paused jobs; resume any paused job.
5. Report: total prompt and completion tokens split by model (8B vs 1B, including repairs), total USD at DeepInfra batch rates, cost per post, projection per 2,000 and 10,000 posts, plus counts of published, skipped and failed topics.

## Decision needed before starting
- Publish status: private (as in the test runs), draft, or published.

## Technical details
- Site id `afe916b7-d3ee-4c48-85a0-a6ca50f8ce68`; jobs: `template=listicle_2027`, `ai_provider=deepinfra`, model `llama-only`, kicked via the bulk-generate watchdog.
- Cost = sum of `token_usage` on the jobs' posts and `bulk_job` usage, priced at 50% of DeepInfra live rates (8B $0.02/$0.05, 1B $0.005/$0.01 per 1M); figure is from recorded tokens, not the DeepInfra invoice.
- Expected AI cost: roughly $0.35–$0.45 total; time several hours because each batch window takes 10–20+ minutes.
