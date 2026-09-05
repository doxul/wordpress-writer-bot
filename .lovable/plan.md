# Swap Mistral Nemo for Ministral 3 8B in Bulk Generate

## What changes

In the Bulk Generate model list:
- Remove "Mistral Nemo 12B v24.07".
- Add "Ministral 3 8B v25.12" alongside the existing 3B option.

Everything else about bulk generation stays the same.

## Technical detail

- `src/components/bulk/BulkGenerator.tsx` (`mistralModels`, L22-27): drop `open-mistral-nemo`, add `{ value: 'ministral-8b-latest', label: 'Ministral 3 8B v25.12' }`.
- `src/types/index.ts` (`MistralModel`): remove `'open-mistral-nemo'`, add `'ministral-8b-latest'`.
- `src/components/settings/AISettings.tsx`: same swap in its Mistral model list so Settings and Bulk Generate stay in sync; if the saved default was Nemo, it falls back to the first list entry.
- `src/lib/costEstimator.ts`: already prices `ministral-8b-latest`; add a `ministral-8b` prefix match next to the existing `ministral-3b` one so cost reports resolve it.

No prompt, template, or edge function changes.
