## Bug

For the Annie Monroe post:
- "At a Glance" says **Los Angeles, California**
- Intro paragraph says **Kansas**
- Personal life paragraph says **unspecified / unknown**

### Root cause

In `supabase/functions/generate-post/index.ts` (lines ~4125–4232 and ~4235+), the article/intro/section2 AI calls and the "At a Glance" bio extraction are launched **in parallel**. The article prompts only receive: `topic`, `subjectName`, `headingFigure`, `researchBlock`, and the strict-subject guard. They never see the extracted bio facts (birthPlace, birthDate, nationality, profession). The model therefore invents a birthplace in the intro ("Kansas"), stays vague in the body ("unspecified"), and only the bio cascade — which finishes later and runs independently — fills the glance row with the correct value ("Los Angeles, California").

Same risk exists for birthDate, nationality, and profession (any of these can drift between body and glance for the same reason).

## Fix

File: `supabase/functions/generate-post/index.ts`. Templates, prompt wording, layout, and other sections stay untouched.

### 1. Extract key facts BEFORE the article AI calls fire

- Move the fast portion of the bio cascade (Wikidata + FamousBirthdays + Wikipedia + searlo-primary, i.e. the steps that already populated `birthPlace=Los Angeles…` in the Annie Monroe logs) so it runs **before** `aiCalls.push(generateWithAI(filledArticlePrompt))`.
- Only `birthPlace`, `birthDate`, `nationality`, `profession` are needed for this pre-step. Capture them into a small `factsForPrompt` object.
- The full bio cascade (socials, spouse, children, refinements, Perplexity gap-fill, Mistral refine) keeps running afterwards / in parallel with the AI calls — no change to the existing 50s budget behaviour, because the new pre-step reuses results already cached by the existing cascade (no duplicate network calls).

### 2. Inject the facts as STRICT FACTS into article/intro/section2 prompts

When any of `birthPlace`, `birthDate`, `nationality`, `profession` are known (not empty, not "Unknown"), append a single block to `filledArticlePrompt`, `filledIntro`, and `filledSection2`:

```
STRICT FACTS — use these exact values throughout. Do not invent or contradict them:
- Birth place: <birthPlace>
- Date of birth: <birthDate>
- Nationality: <nationality>
- Profession: <profession>
If a fact above is not listed, do not invent one — write around it.
```

Only include the lines for facts that are actually known; omit any line whose value is empty / "Unknown" so the model isn't told a fact it shouldn't state.

### 3. Keep "At a Glance" rendering unchanged

The glance table still reads from the full `bioData` object built later in the pipeline (line ~6828), so its output is unchanged. The pre-step just ensures the body matches.

## Verification

- Regenerate "Annie Monroe Net Worth": confirm the intro, personal-life paragraph, and At a Glance all agree on **Los Angeles, California** (and on birth date / nationality / profession).
- Regenerate "Tom Cruise Net Worth": confirm the article still reads the same and the glance row is unchanged.
- Tail edge-function logs for a new "Facts injected into prompts: …" line to confirm the pre-step ran and which fields were injected.
