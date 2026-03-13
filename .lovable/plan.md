

## Add Ministral 3 3B to Bulk Generator

### Change

In `src/components/bulk/BulkGenerator.tsx`, add the new model entry to the `mistralModels` array:

```typescript
const mistralModels = [
  { value: 'mistral-large-2512', label: 'Mistral Large 3 v25.12' },
  { value: 'ministral-3b-2512', label: 'Ministral 3 3B (cheap)' },
];
```

No other changes needed — the selected model string is passed directly to the Mistral API by the edge function.

