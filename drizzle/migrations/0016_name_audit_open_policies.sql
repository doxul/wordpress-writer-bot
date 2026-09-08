DROP POLICY IF EXISTS "Users manage own name audit jobs" ON public.name_audit_jobs;
DROP POLICY IF EXISTS "Users manage own name audit findings" ON public.name_audit_findings;

CREATE POLICY "Authenticated manage name audit jobs" ON public.name_audit_jobs
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE POLICY "Authenticated manage name audit findings" ON public.name_audit_findings
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.name_audit_jobs TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.name_audit_findings TO authenticated;
GRANT ALL ON public.name_audit_jobs TO service_role;
GRANT ALL ON public.name_audit_findings TO service_role;