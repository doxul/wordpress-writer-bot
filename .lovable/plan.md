# Creator Connections auto-tagging (Llama 3.1 8B)

## Step 1 — Tag the existing OLEVS watches now
The database has 7 campaign products. The Timex watch already has audience "men" and keyword "watch". The other 6 OLEVS watches have no audience or keywords, so the matcher skips them right now. They get audience `men` and keywords such as `watch`, `luxury`, `wristwatch`, `fashion`. The running bulk job picks them up on its next Amazon research step for posts about men (men, dad, father, husband, boyfriend, uncle, grandpa and similar). Posts that are already published stay unchanged.

## Step 2 — Automatic product scanner
- **On import:** each product saved in Creator Connections is sent once to **Llama 3.1 8B on DeepInfra**, the same model that writes bulk text. The model reads the Amazon title, category and feature bullets and returns:
  - audience: gender (men / women / unisex) and age group (baby, kid, teen, adult, senior)
  - product type words (watch, wallet, massage gun …)
  - interest or occasion themes (golf, travel, fitness, office, anniversary …)
  - recipient words (dad, husband, boyfriend, coworker …)
- **"Auto-tag products" button** on each campaign. It scans every product that has no tags, or rescans the ones you select.
- **Your edits win:** tags you edit by hand are marked as manual, and later scans never overwrite them.
- **Fallback without AI:** when the AI reply is unreadable, or the AI service is down, rule-based extraction from the title fills the tags (for example "for Men", "Men's", "Women's", "Kids"), so a product never stays untagged.
- **Smarter matching during bulk runs:** a broad post such as "gifts for men" uses any product whose audience matches. A specific post such as "gifts for golfers" needs a matching theme or product word. The current safety checks stay in place: wrong gender, wrong age and expired campaigns are never used. Ranking stays highest commission first, with the less-used product winning a tie.
- **Cost:** about one short 8B call per product, a tiny fraction of a cent. No AI calls are added at post-generation time.

## Technical details
- Data fix: `creator_campaign_products` update for the 6 untagged ASINs, setting `audience_tags=['men']` and `keywords=['watch','luxury','wristwatch','fashion']`.
- Migration: add `tags_source text default 'none'` (none/rules/ai/manual) and `tagged_at timestamptz`.
- New edge function `creator-autotag`: accepts up to 25 product ids. It calls DeepInfra `meta-llama/Meta-Llama-3.1-8B-Instruct` with JSON output, validated by Zod. Parsing and normalising live in the tested `_shared/creator-tags.ts`: lowercase, deduplicated, at most 12 keywords, audience limited to an allowlist. A rules fallback handles bad replies. Products with `tags_source='manual'` are skipped.
- `creator-resolve` save flow (in `CreatorConnections.tsx`) calls `creator-autotag` after the products are inserted. The edit dialog sets `tags_source='manual'`.
- `creator-picks.ts`: the matcher also uses the title/category tokens (already partly used) and the recipient words. Tests: dad/uncle → men watch; golf topic does not match a plain watch; a women's item never goes into a men's post.
- Tests: `creator-tags_test.ts` (AI JSON parsing, the fallback rules, manual protection) and an updated `creator-picks_test.ts`.
- AGENTS.md rule: product tagging uses Llama 3.1 8B once per product on import, never at generation time.
