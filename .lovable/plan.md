## Replace Mistral model choices in Bulk Generate

**File:** `src/components/bulk/BulkGenerator.tsx` (lines 18-21)

Replace the `mistralModels` array with exactly the 4 models you specified — no others.

```ts
const mistralModels = [
  { value: 'mistral-large-2512', label: 'mistral-large-2512 (mistral large 3)' },
  { value: 'open-mistral-nemo', label: 'Mistral Nemo 12B v24.07' },
  { value: 'ministral-3b-latest', label: 'Ministral 3 3B v25.12' },
  { value: 'mistral-small-latest', label: 'Mistral Small 4 v26.03' },
];
```

### Notes
- Labels are exactly what you wrote.
- `ministral-14b-2512` and any other entries removed.
- `value` strings are the Mistral API model IDs the edge function already accepts — no backend changes.
- Only the Bulk Generate selector is touched.