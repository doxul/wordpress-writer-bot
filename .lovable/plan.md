

## Remove Extra Mistral Models from Bulk Generator

### Change

In `src/components/bulk/BulkGenerator.tsx`, reduce the `mistralModels` array to only contain the single entry for Mistral Large 3 v25.12:

```typescript
const mistralModels = [
  { value: 'mistral-large-2512', label: 'Mistral Large 3 v25.12' },
];
```

Remove all other Mistral model entries (lines 20-24). The default model selection logic and provider change handler already default to `aiSettings.defaultMistralModel` which is `'mistral-large-2512'`, so no other changes are needed.

