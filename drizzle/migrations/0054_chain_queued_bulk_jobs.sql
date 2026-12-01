CREATE OR REPLACE FUNCTION public.start_next_queued_bulk_job()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status IN ('completed','failed','cancelled') AND OLD.status IS DISTINCT FROM NEW.status THEN
    UPDATE public.bulk_generation_jobs SET status='running', lease_expires_at=NULL, current_activity='Starting queued run', updated_at=now()
    WHERE id = (SELECT id FROM public.bulk_generation_jobs
                WHERE site_id = NEW.site_id AND status='pending' AND current_activity='Queued'
                ORDER BY created_at LIMIT 1);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_start_next_queued_bulk_job ON public.bulk_generation_jobs;
CREATE TRIGGER trg_start_next_queued_bulk_job AFTER UPDATE OF status ON public.bulk_generation_jobs
FOR EACH ROW EXECUTE FUNCTION public.start_next_queued_bulk_job();