CREATE TABLE public.name_audit_names (
  job_id uuid NOT NULL REFERENCES public.name_audit_jobs(id) ON DELETE CASCADE,
  idx integer NOT NULL,
  person_key text NOT NULL,
  members jsonb NOT NULL DEFAULT '[]'::jsonb,
  PRIMARY KEY (job_id, idx)
);

GRANT SELECT ON public.name_audit_names TO authenticated;
GRANT ALL ON public.name_audit_names TO service_role;

ALTER TABLE public.name_audit_names ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone authenticated can read audit names"
ON public.name_audit_names FOR SELECT TO authenticated USING (true);
