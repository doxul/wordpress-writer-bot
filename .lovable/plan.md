# Switch DeepInfra default to DeepSeek-V4-Flash-0731

## Goal
All DeepInfra batch work (new runs and the currently active runs) uses `deepseek-ai/DeepSeek-V4-Flash-0731` for cheaper input tokens, with no lost or duplicated paid posts.

## Steps
1. **Update the default model** in the Bulk page model list and in the batch worker (including the DeepSeek recipe-card and repair batches), and update the label to "DeepSeek V4 Flash 0731". Update the model-selection tests to expect the new ID.
2. **Pause the active runs safely**: pause each running DeepInfra job only between batch windows. Batches already submitted to DeepInfra under the old model are kept and finished — their paid results are imported, repaired and published as normal (they are already paid for, so re-sending them would cost more).
3. **Switch the paused jobs** to the new model (stored per job), so only *new* batches submitted after this point use 0731.
4. **Resume the jobs** from their saved cursor. Existing safeguards (window reuse, carry-over, duplicate settling, progress reconciliation) prevent skipped or regenerated topics.
5. **Verify**: run the existing batch tests, confirm the next submitted batch on each job shows the 0731 model, and compare published/remaining counts before and after to confirm nothing was lost.

## Notes
- Llama prose half of recipe hybrid runs stays unchanged.
- Article templates and prompts are not touched.
- Savings apply only to batches submitted after the switch.
