

## Break Recipe Card Body into Separate Full-Width Sections

Currently (lines 900-907), Ingredients, Equipment, Instructions, Nutrition, and Notes are all inside a single `meadow-main` container with a 2-column flex layout. The plan is to break them into 5 separate full-width sections stacked vertically, each in its own container div.

### Changes

**File: `supabase/functions/generate-post/index.ts` (lines 900-907)**

Replace the single `meadow-main` div with 5 separate section divs, all full-width, same background (`colorBgLight`), same padding, using Delius font:

1. **Ingredients Section** — Full-width container with the `ingredientGroupsHtml`, heading "Ingredients"
2. **Instructions Section** — Full-width container with `instructionsHtml` as an ordered list, heading "Instructions"
3. **Equipment Section** — Full-width container with equipment list (only if equipment exists), heading "Equipment"
4. **Nutrition Section** — Full-width container with nutrition items, heading "Nutrition"
5. **Notes Section** — Full-width container with notes (only if notes exist), heading "Notes"

Each section will:
- Be a separate `<div>` with `padding:32px`, `background:colorBgLight`
- Have a bottom border separator between sections (`border-bottom:1px solid colorBorder`)
- Keep the same styling/classes as current (`.wprm-recipe-*` prefixed)
- Stay inside the outer recipe card container (so the card border/rounding still wraps everything)
- All HTML collapsed to single lines to avoid WordPress `wpautop` `<br>` injection

### Structure After Change

```text
┌─ Recipe Card Container ─────────────────────┐
│ [Intro Header - unchanged]                   │
├──────────────────────────────────────────────┤
│ Ingredients (full width)                     │
├──────────────────────────────────────────────┤
│ Instructions (full width)                    │
├──────────────────────────────────────────────┤
│ Equipment (full width, if exists)            │
├──────────────────────────────────────────────┤
│ Nutrition (full width, if exists)            │
├──────────────────────────────────────────────┤
│ Notes (full width, if exists)                │
└──────────────────────────────────────────────┘
```

No other files need to change. Edge function will be redeployed after the edit.

