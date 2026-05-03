## Why Darcy Donavan still showed garbage

From the edge function logs for that generation:

```
spouse:  "husband"            (source: searlo-bio:spouse)
children:"two, an"            (source: searlo-bio:children)
parents: "Unknown, Unknown"   (source: searlo-mistral)
```

Three separate bugs in `supabase/functions/generate-post/index.ts` let this through:

1. **Snippet regexes accept common nouns.** The spouse regex (`text.match(/\bSpouse(?:\(s\))?\s*[:\-]\s*(...)/...`) and the "married to" / "wife is" patterns happily capture single words like `husband` or `wife` because the snippet text often reads "...her husband..." with no real name. Same for children — the fallback `\bhas\s+(\d+)\s+(?:children|kids|...)/i` returns `"two"`, and a sibling pattern produced `"two, an"` from prose like "two, an actress and...".
2. **`isInvalid()` in the Mistral refinement pass only checks `parents` and `spouse`** — `children` is never validated, and even for spouse it only rejects lowercase / prose-word strings. `"husband"` starts lowercase so it WOULD be replaced — but the Mistral call returned `"Unknown"` for spouse (Darcy's marriage isn't widely reported), and the loop skips Unknown responses, leaving the garbage in place.
3. **`"Unknown, Unknown"` is treated as a valid value.** The refinement only treats `oldV` as invalid via `isInvalid`, which doesn't catch the literal string `Unknown, Unknown` (starts capital, no prose words). So Mistral's fresh `"Unknown"` reply gets discarded as "shorter than current" and the bogus pair sticks.

## Fix (single file: `supabase/functions/generate-post/index.ts`)

### A. Tighten snippet extraction (around L2615-2645)

- Spouse: after capturing `sv`, reject if the result (after stripping leading `to/the/his/her`) is just a common noun (`husband|wife|spouse|partner|boyfriend|girlfriend|ex`) or a single lowercase token. Require ≥2 capitalized name tokens for the broader patterns (already partly true — extend to all branches).
- Children: reject captures that are just bare counts followed by junk (`"two, an"`, `"3, the"`, `"5, and"`). Accept either a pure integer (`"3"`) or a list of capitalized names; otherwise drop. When result is a bare number, normalize to the digit only.
- Parents: in addition to existing `proseWords` filter, reject the literal string `Unknown` or anything that contains `Unknown` after split (so `"Unknown, Unknown"` is dropped here too).

### B. Add a pre-refinement sanitizer (just before L2906)

Run a small `scrubInvalid(merged)` step that nulls out:
- `spouse` if value matches `/^(husband|wife|spouse|partner|ex)$/i` or has no capitalized token.
- `children` if value isn't `^\d+$`, `^\d+\s*\(.+\)$`, or a comma list of `^[A-Z]\w+`.
- `parents` if value contains `Unknown` or matches the existing prose filter.

Wiping these to empty means the Mistral refinement pass treats the field as missing and will fill it from public knowledge (which works for figures like Ron Paul / Chuck D) instead of trying to "lengthen" the existing garbage.

### C. Extend `isInvalid()` in the refinement loop (L2956)

- Add `children` to the validated keys with the same shape rules as in B.
- For all three family fields, also flag any value containing the substring `Unknown` (case-insensitive) as invalid.
- Allow the loop to overwrite invalid `oldV` even when the new value is a clean `"Unknown"` (i.e., explicitly clear bad data when Mistral can't confirm). Today the early `if (/^unknown$/i.test(newV)) continue;` blocks this — change it so that when `oldV` is invalid AND `newV === 'Unknown'`, we set `merged[k] = ''` and source to `searlo-mistral-refine:cleared`. The downstream UI already renders empty as `Unknown`.

### D. Logging

Add one log line `Bio scrub: cleared <keys>` so we can see in the function logs which fields were thrown away before refinement. Keep the existing `Bio refinement (...) upgraded` / `no upgrades applied` lines.

## Out of scope

- No template, prompt, DB, RLS, or UI changes.
- Other LLM providers and routing untouched.
- No new dependencies; pure logic edits inside the existing `runBioCascade` function.

## Validation

After deploy, regenerate **Darcy Donavan** (`skip_duplicate_check=true`). Expected log output:
- `Bio scrub: cleared spouse,children,parents`
- `Bio refinement (mistral-large-2512) upgraded:` lists whatever Mistral could confirm, or `no upgrades applied` if it couldn't.
- Final bio shows clean `Unknown` (not `"husband"` / `"two, an"` / `"Unknown, Unknown"`) for any field Mistral declined.

Spot-check **Ron Paul** and **Chuck D** to confirm the public-figure path still produces full names + parents.
