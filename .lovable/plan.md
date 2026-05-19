## Revert listicle to single-model behavior

**File:** `supabase/functions/generate-post/index.ts` (line 720)

The listicle currently forces `mistral-small-latest` for batched product descriptions whenever the user picks any Mistral model. Remove that override so the whole template — intro + product titles + product descriptions + any refill/fallback calls — uses the exact model selected on the Bulk Generate page.

### Change

```ts
// Before
const batchModelOverride = currentProvider === "mistral" ? "mistral-small-latest" : undefined;

// After
const batchModelOverride: string | undefined = undefined;
```

Also update the comment above (lines 696-700) so it no longer claims a cheap-model override is used.

### Result
- Select **Mistral Large 3 (mistral-large-2512)** → intro + all product blurbs use Mistral Large.
- Select **Mistral Small 4 (mistral-small-latest)** → intro + all product blurbs use Mistral Small.
- Same for Nemo / Ministral 3B — whatever you pick is what runs.
- Per-product fallback and last-ditch refill already inherit `currentModel`, so they will follow the selection automatically.

### Out of scope
- No template prompt changes (Listicle prompts stay locked).
- No UI changes — Bulk Generate selector already updated in previous step.
- Other templates (Recipe, Joke, Net Worth, Fashion News, Info List) untouched.