-- Add scheduling columns to bulk_generation_jobs
ALTER TABLE public.bulk_generation_jobs
ADD COLUMN schedule_interval_hours integer DEFAULT 0,
ADD COLUMN schedule_first_immediate boolean DEFAULT true;