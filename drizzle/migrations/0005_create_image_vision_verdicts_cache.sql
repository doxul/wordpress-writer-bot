CREATE TABLE public.image_vision_verdicts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cache_key text NOT NULL UNIQUE,
  subject_key text NOT NULL,
  image_url text NOT NULL,
  ok boolean NOT NULL,
  reason text,
  model text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_image_vision_verdicts_subject ON public.image_vision_verdicts (subject_key);

GRANT SELECT ON public.image_vision_verdicts TO authenticated;
GRANT ALL ON public.image_vision_verdicts TO service_role;

ALTER TABLE public.image_vision_verdicts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated users can read image verdicts"
ON public.image_vision_verdicts
FOR SELECT
TO authenticated
USING (true);