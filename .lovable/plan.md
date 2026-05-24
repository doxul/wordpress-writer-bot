Root cause: the backend table that stores content templates has a type constraint that allows `listicle`, `article`, `recipe`, `infolist`, etc., but does not allow `joke`. The app is now correctly trying to save your custom joke prompt, but the database rejects it before it can persist.

Plan:

1. Update the backend constraint on `content_templates`
   - Keep all currently allowed template types.
   - Add `joke` as an allowed template type.
   - Do not change any joke template layout, structure, or prompt defaults.

2. Verify the save path
   - Confirm the custom joke prompt can be saved as a `joke` template row.
   - Confirm the template editor only shows success after the prompt is actually stored.

3. Keep generation behavior unchanged
   - The existing generation flow should then pick up the saved `joke` prompt instead of falling back to the hardcoded default.

Technical details:

```sql
ALTER TABLE public.content_templates
DROP CONSTRAINT IF EXISTS content_templates_type_check;

ALTER TABLE public.content_templates
ADD CONSTRAINT content_templates_type_check
CHECK (type = ANY (ARRAY[
  'listicle', 'howto', 'review', 'comparison',
  'article', 'recipe', 'infolist', 'joke'
]));
```

After this is approved, I’ll apply the database migration and then validate that saving the joke template no longer triggers the constraint error.

<presentation-actions>
<presentation-link url="https://docs.lovable.dev/tips-tricks/troubleshooting">Troubleshooting docs</presentation-link>
</presentation-actions>