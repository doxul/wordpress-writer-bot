# Roadmap
- [x] Add 9.5/10 to every featured pick; all 84 posts confirmed applied in preceding conversation.
- [x] Select ready/failed and applied creator insertions across all history pages with counts, clear-selection and run summary; pagination/action regression tests added.
- [x] Finish repositioning existing creator picks; all 84 posts confirmed applied in preceding conversation.
- [x] Fix traffic scan timeouts: one fresh-signal read retry within 18 seconds, shared 45-second operation deadline, no automatic content-write retries. Checked CSV/paste/full-URL scans, approval, retry, restore, verification/history and appearance trigger; all WordPress reads share the helper, no separate background insertion worker or database network request exists. Amazon apply timeouts now explain safe retry without changing shared generation. 22 tests passed including a write that succeeds before timing out; deployed live test-user CSV scan read Browens and continued with no timeout. Existing pending previews, permissions and live posts unchanged.
- [x] Restore watch campaign visibility and shared-site matching; 18 tests passed, services deployed, six saved watches visible under a different test session, and the reported Browens post matched a 50% watch in the live scan UI. Temporary preview removed; no WordPress writes.
- [x] Fix safe Amazon short-link resolution, including supplied link.amazon/B0awZFNh9; live upload resolved B0DRV8Q9NF and correctly flagged the existing watch as duplicate.
- [x] Apply destination website tags to campaign links, including saved batch assembly; QTPie/Cody tag and campaign-identifier tests passed, generate-post deployed.
- [x] Add paginated WordPress appearance links and copy controls; 13 frontend/helper tests + 77 campaign/listicle regressions passed; saved test-account history copied the exact URL on desktop/mobile, temporary records removed.
- [x] Creator Connections dashboard: campaign CRUD, CSV/link uploads and automatic Amazon details; real Amazon watch upload saved and read back through the UI.
- [x] Commission-first relevant product selection in live/batch bulk generation, usage tracking, tests and deployment; 80 bulk/Amazon/campaign tests, 4 link/CSV tests and 70 listicle regressions passed.
- [x] Verified campaign watch first in 30-product batch prepare and private WordPress post #6593, retained affiliate tag and one usage appearance; temporary campaign/site/jobs removed.
- [x] Increase new DeepInfra bulk windows to 200 topics; active QTPie job keeps its already-submitted 100-topic paid window and adopts 200 at the next new window (70 tests passed, worker deployed).
- [x] Restrict bulk duplicate variants to biography niches (69 tests passed); deployed, restored 51 false skips in the same active QTPie job, and verified it resumed draining saved paid output before revisiting recovered keywords.
- [x] Topics page shows keywords in paste order (#1 first) via tested `src/lib/topicOrder.ts`; 15 tests passed and the live Topics tab verified #1–#4 top-to-bottom.
- [x] Automatically refresh shared app data and active views every 30 seconds and on return/reconnection without page reloads; preserve drafts and loaded keyword pages; 28 tests passed and signed-in test-user check verified a simulated keyword update with unsaved input intact.
- [x] Every keyword AI-checked with retries (no "not AI-checked"); unsure/nonsense keywords removed; tested, deployed, live-checked.
- [x] Smart topic-rewrite fallback, US-English/festival filters, shopping-clutter cleanup, gaming-audience rewrites and obscure-acronym rejection; 42 tests passed, topic-quality deployed and live-checked.
- [x] Audit all 2,970 latest keyword decisions; protect 57 on-niche false-sense verdicts, repair compound/possessive checks and gift duplicate matching; 25 tests passed and live QTPie review kept 7 valid/excluded 5 clear mismatches, without changing saved topics.
- [x] Batch pricing for Listicle 2027 Economy (prepare → batch → one repair batch → assemble); 2-post private test job 1a6a79ac passed
- [x] Run remaining 16 QTPie topics as private batch (job 08bc353d) and report measured cost
- [x] Expose the existing Listicle 2027 DeepInfra 8B + 1B Economy hybrid in Bulk
- [x] Generate first 20 of QTPie's 38 topics (job 050fb5d3-a85b-4f0c-9dc1-d0c55cb4dc42); all 20 verified private in WordPress, 20–30 cards each; recorded-token AI estimate $0.02924, not a verified provider charge (logs lost early calls; retry accounting incomplete)
- [x] Apply Listicle 2027 grouped generation, deterministic categories/criteria, and Llama 8B/1B routing
- [x] Run 78 regression checks, deploy, generate 30 real products as a test user, verify filters/mobile; sample projects $6.03/10k AI-only including repairs, not a $5 guarantee
- [x] Retry truncated network streams in all batch runs (14 checks passed; worker deployed)
- [x] Resume My Good Recipes from saved paid outputs (running in app; new published posts recorded)
- [x] Per-run recipe-card model option (Mistral Small 24B allowed), tested, worker deployed
- [x] Add `recipe_card_model` field to bulk runs
- [x] Prioritize returned paid rows before duplicate scans and eliminate competing self-continuations (38 checks passed; deployed drain path observed)
- [x] Start 100-post published hybrid test on Seal Beach Food Tours with Mistral recipe cards (completed per verified history)
- [x] Report test cost + quality vs DeepSeek (reported in preceding conversation)
- [x] Replace DeepInfra default, recipe-card default and repairs with Mistral Small 24B, preserving Llama prose and paid batches
- [x] Run model and repair regression checks and deploy worker (46 checks passed; Bulk selector verified; new Mistral repair output not yet observed)

- [x] Uploaded traffic URLs only: preview, approval, one featured pick, backups/restore and appearances; service deployed, 29 tests passed, real owner-scope rejection and desktop/mobile fixture flow verified; no live WordPress posts changed.
- [x] Verify live featured-pick insertion; prior conversation confirmed all 84 updates through the backup/reposition flow.
- [x] Add site-first traffic CSV upload with slug expansion, preserving upload order and existing insertion safeguards; 33 tests passed and signed-in desktop/mobile CSV upload verified without scanning or modifying live posts.
- [x] Correct traffic scans for shared connected sites and safe www redirects; 24 regression tests passed, deployed service returned 200 for the rejected Browens URL and its live title appeared in the signed-in UI; no insertion or live post changes.
- [x] Handle analytics homepage, blog/archive and mismatched-permalink rows as safe skips; 28 tests passed and deployed CSV scan returned 200 for both reported URLs then read the next real post, without live writes. Reviewed CSV/paste/full-URL and slug imports, preview/selection, apply/retry/restore/history and shared WordPress requests; skips cannot create backups or updates. No separate background or database URL-scan path exists.

- [x] Add plural-first recipient duplicates to Topics and Bulk with verified slug-only URL corrections; deployed and live private-post upload verified without changing title/content/status.
- [x] Store and display per-site URL correction history; desktop/mobile and reload verified, temporary private post/history removed; 23 Bun and 8 Deno checks passed. RankMath redirect installation remains site-controlled and its confirmation is shown honestly.

## Plural-first keywords (14 Dec 2026)
- [x] Shared rule: "gift" → "gifts", recipient plural; Topics, Bulk form and bulk run use it; tests from the doctor examples; deploy
- [x] Put QTPie's singular-renamed URLs back to plural (loop check on the first)
- [x] Saved keywords: nothing to rename, the Topics list is empty on every site
- [x] Several posts for one keyword: keep one, redirect + private the rest (test redirect on a private test post first), history + restore
- [x] Live check: upload the four doctor forms on QTPie

- [ ] QTPie Turbo vs Lite comparison report (tokens, cost, repairs, quality) — waits on bulk runs a1a1a1a1-0489-4a01-8a01-000000000001 (llama-turbo, 245) and b2b2b2b2-0489-4b02-8b02-000000000002 (llama-lite, 244, queued) finishing.

## Approved live recipe transition
- [x] Switch only Tyrone and Totally to sequential live DeepInfra recipes; preserve paid topics and batch-only bounded catch-up, with tested publication indexes.
- [x] Deploy and verify live DeepInfra usage on both sites; 12 Totally and 10 Tyrone posts published by 17:50 UTC, all orange + Outfit. WordPress sample posts and Bulk Create activity verified; no live posts matched reserved paid topics.
