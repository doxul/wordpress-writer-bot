ALTER TABLE public.topics ADD COLUMN IF NOT EXISTS sort_order bigint;

UPDATE public.topics t
SET sort_order = sub.so
FROM (
  SELECT id, (EXTRACT(EPOCH FROM created_at) * 1000000)::bigint + ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY created_at, id) AS so
  FROM public.topics
) sub
WHERE t.id = sub.id AND t.sort_order IS NULL;

CREATE INDEX IF NOT EXISTS topics_user_sort_order_idx ON public.topics (user_id, sort_order);