

## Redesign Recipe Card — Section 1: Intro Card

**Reference image:** A two-column intro header with image on left, title + stars + tagline + buttons on right, followed by a full-width times row and colored pills below.

### Changes

**File: `supabase/functions/generate-post/index.ts`**

**1. Add `restingTime` to the recipe JSON prompt (line 738)**
Update the recipeDataPrompt to also request `restingTime` from the AI so we have all 4 time fields (Prep, Cook, Resting, Total).

**2. Replace the Meadow Header section (lines 853-886)**
Replace the current header with the new intro card layout:

- **Two-column layout:** Image (left, ~40%) + content (right, ~60%)
  - **Image:** Use `featuredImageUrl` (the Google-scraped image) inside an `<img>` tag, rounded corners
  - **Title:** `<h2>` with the recipe title
  - **Star rating:** 5 gold star SVGs (★) + text like "4.52 from 873 votes" — rating randomized between 4.50–4.95, votes randomized between 500–2000
  - **Tagline:** A single AI-generated sentence about how good the recipe is (we'll add this as an additional AI call, or generate it from the description)
  - **Buttons row:** "Print Recipe", "Pin Recipe", "Add to Collection" — outlined style matching the reference image (border, no fill, dark text)

- **Full-width times row** below the two columns:
  - 4 columns: Prep Time, Cook Time, Resting Time, Total Time
  - Separated by top/bottom accent borders, centered text

- **Colored pills row** below times:
  - Servings, Course, Cuisine, Calories — using the existing accent color pills

**3. Generate random rating/votes at build time**
Add two lines before the header HTML:
```typescript
const rating = (4.5 + Math.random() * 0.45).toFixed(2);
const votes = Math.floor(500 + Math.random() * 1500);
```

**4. Generate a tagline from the recipe description**
Use a substring of `recipeData.description` or add a short AI-generated line. To avoid an extra AI call, we'll derive it from the existing description field (first sentence).

**5. Collapse all new HTML onto minimal lines** to prevent WordPress `wpautop` from injecting `<br>` tags (per existing pattern).

**6. Update the recipe JSON prompt** to also request `restingTime` and `course`/`cuisine` fields for the pills.

**7. Redeploy the edge function.**

### Structure of new intro card HTML

```text
┌─────────────────────────────────────────────────┐
│  ┌──────────┐   Title (H2)                      │
│  │          │   ★★★★★ 4.52 from 873 votes       │
│  │  IMAGE   │   "A delicious easy recipe..."     │
│  │          │   [Print] [Pin] [Add to Collection]│
│  └──────────┘                                    │
├─────────────────────────────────────────────────┤
│ Prep Time │ Cook Time │ Resting Time │ Total Time│
│  15 mins  │  15 mins  │   30 mins    │   1 hr    │
├─────────────────────────────────────────────────┤
│ [Servings: 2] [Course: Pizza] [Cuisine: Italian] [Calories: 482] │
└─────────────────────────────────────────────────┘
```

