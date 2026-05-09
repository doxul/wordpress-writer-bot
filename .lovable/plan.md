## Diagnosis

I curled the live page after your new bulk run:

```
border-left:4px solid #2D7FF9   ← all cards same blue, no cycling
font-family:-apple-system, …    ← still no Delius
no data-jf-font on container
```

Two distinct causes:

### 1. Cycling colors not in the rendered output
The source code is correct (`generate-post/index.ts` has `ACCENTS = ['#2D7FF9','#F47C7C','#F5A623']` and `pickAccent`). The edge function gets redeployed automatically after agent edits, but your bulk job appears to have run against the previous deployment. Re-running bulk after this turn (which forces a fresh deploy) should produce cycling colors. We can additionally verify by force-deploying `generate-post` and `republish-posts` as part of this plan.

### 2. Delius font not applied
Root cause: the joke template uses a synthetic `default-joke` seed in `src/stores/appStore.ts` that has **no `fontFamily` field**, and there's still no joke override row in the database (`select … where type='joke'` returned 0 rows). So when bulk-generate reads `template.font_family`, it gets `null` and passes `fontFamily: ''` to generate-post, which falls back to the system stack.

Saving the template editor with Delius selected would create the DB row, but the seed itself should also default to Delius so it works out of the box and matches what the editor shows you.

## Fix

1. **`src/stores/appStore.ts`** — add `fontFamily: 'Delius'` to the `default-joke` seed (line 84-93 block) so the bulk request always carries Delius even before the DB override exists.
2. **Force-deploy** `generate-post` and `republish-posts` so the cycling-color + `data-jf-font` + font-aware republish code is live.
3. **You then**: start a fresh bulk run (new posts will have cycling colors + Delius baked in) **or** click Republish on existing joke posts — the republish function now accepts an optional `fontFamily` override, and if absent falls back to `data-jf-font` on the container.

No template prompts, layout, or schema change.

## Files

- `src/stores/appStore.ts` (one-line addition to the joke seed)
- Re-deploy: `supabase/functions/generate-post`, `supabase/functions/republish-posts`
