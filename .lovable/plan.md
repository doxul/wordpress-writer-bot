## What's actually wrong on the live Dreka Gates page

Live At-a-Glance shows:
- Spouse: `Kentrell DeSean Gaulden` (should be `Kevin Gates`)
- Children: `Unknown` (should be `Islah Koren Gates, Khaza Kamil Gates`)
- Parents: `Kevin Gates` (should be `Unknown`)

## Why each one is happening (verified in `supabase/functions/generate-post/index.ts`)

1. **Spouse is the legal name, not the stage name.** The previous fix at line 3192 only blocks the *upgrade* swap (`Kevin Gates → Kentrell DeSean Gaulden`). For Dreka Gates the cascade itself returned the legal name first, so there was nothing to "swap from" — the guard never triggers.

2. **Parents = Kevin Gates is not detected as a collision.** The final cross-role sanitizer at lines 3886–3902 uses `isSelfName` token overlap. `"Kentrell DeSean Gaulden"` and `"Kevin Gates"` share zero tokens, so the overlap check passes and parents survives.

3. **Children = Unknown.** Either the Mistral/Searlo fill returned a format the new validator at line 3910 still rejects (e.g. `"2 — Islah and Khaza Gates"`, `"2 children: Islah Koren Gates and Khaza Kamil Gates"`), or it returned `"Unknown"` because the targeted query is still too narrow.

## Fix plan

### A. Alias-aware spouse normalization (new)
Add one lightweight Mistral call right after the cascade+refinement merge, only when `spouse` is set and `looksLikePersonName`:
- Prompt: "Public/stage name of `<spouse value>` if they are a public figure; otherwise return the same name." Reply JSON `{ "publicName": "..." }`.
- If `publicName` differs and is shorter / more well-known, replace `spouse` with it.
- Cache the original legal name in `bioData.spouseLegalName` for debug logging only (not rendered).

This converts `Kentrell DeSean Gaulden → Kevin Gates`, after which the existing cross-role overlap check at 3896 will correctly clear `parents = Kevin Gates`.

### B. Strengthen cross-role overlap to handle aliases
In `crossContaminates` (line 2684) and the final sanitizer (3886–3902), also compare against a small alias set built during this run:
- `{ spouse: [spouseValue, spouseLegalName], ... }`
- Any token-level match against any alias of a higher-priority role triggers clearing.

This is the safety net if step A's alias call fails or is skipped.

### C. Parents extraction guard
Before accepting any `parents` value from cascade/refinement/body-mining, reject it if the candidate string equals or is fuzzy-equal to the current `spouse` value OR its alias. Also reject parent candidates whose surrounding snippet contained `wife|husband|married|partner|spouse|girlfriend|boyfriend` within ~40 chars (already partially in the code — extend it to the cascade merge path, not just body-mining).

### D. Children: broaden queries and accept more formats
1. Add an extra targeted Searlo/Mistral query: `"<subject> kids names daughter son list"` and `"<subject> children full names"`.
2. Loosen the children format validator at line 3910 to also accept:
   - `N – Name1, Name2` / `N — Name1 and Name2` / `N: Name1, Name2`
   - `N children: Name1, Name2`
   - `N (Name1 and Name2)`
   - Plain count with trailing names separated by `and`
3. If the Mistral refine returns a clean name list but the count is missing, keep the names (don't reject for missing count).

### E. Logging
- Log alias resolution: `Bio alias: spouse "<legal>" → public "<stage>"`.
- Log every cross-role clear with both values.
- Log children rejection reason (which regex branch failed) to make future regressions obvious.

### F. Deploy + verify
- Deploy `generate-post`.
- Regenerate `dreka gates net worth` with `skip_duplicate_check=true`.
- Expected: Spouse `Kevin Gates`, Children populated with at least the two known names, Parents `Unknown`.

## Files to change
- `supabase/functions/generate-post/index.ts` (only file with logic changes)
- `.lovable/plan.md` (kept in sync)

No DB or schema changes. No new secrets — uses existing `MISTRAL_API_KEY` for the alias resolution.
