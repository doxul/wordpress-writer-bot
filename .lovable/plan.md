

## Fix Ministral 3 14B Model ID

The current model ID `mistral-small-2503` is incorrect. The correct API model ID for Ministral 3 14B is `ministral-14b-2512`.

### Change

In `src/components/bulk/BulkGenerator.tsx`, line 22, update:

```typescript
// From:
{ value: 'mistral-small-2503', label: 'Ministral 3 14B' },

// To:
{ value: 'ministral-14b-2512', label: 'Ministral 3 14B' },
```

Single line change, no other files affected.

