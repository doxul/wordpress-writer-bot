UPDATE public.bulk_generation_jobs
SET topics = (
  SELECT jsonb_agg(
    CASE
      WHEN jsonb_typeof(elem) = 'string' THEN jsonb_build_object('name', elem, 'keywords', '[]'::jsonb)
      ELSE elem
    END
  )
  FROM jsonb_array_elements(topics) AS elem
),
status = 'pending',
current_index = 0,
updated_at = now()
WHERE id = '4b266e1c-f96c-4899-8c3c-9f6bf9dc2e8e';