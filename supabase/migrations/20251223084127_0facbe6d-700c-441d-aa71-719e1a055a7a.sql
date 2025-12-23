-- Create bulk generation jobs table
CREATE TABLE public.bulk_generation_jobs (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id uuid NOT NULL,
  site_id uuid REFERENCES public.wordpress_sites(id) ON DELETE CASCADE,
  template_id text NOT NULL,
  topics jsonb NOT NULL DEFAULT '[]',
  status text NOT NULL DEFAULT 'pending',
  current_index integer NOT NULL DEFAULT 0,
  total_count integer NOT NULL DEFAULT 0,
  completed_posts jsonb NOT NULL DEFAULT '[]',
  failed_posts jsonb NOT NULL DEFAULT '[]',
  error text,
  auto_publish boolean NOT NULL DEFAULT false,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.bulk_generation_jobs ENABLE ROW LEVEL SECURITY;

-- Create policies
CREATE POLICY "Users can view their own jobs" 
ON public.bulk_generation_jobs 
FOR SELECT 
USING (auth.uid() = user_id);

CREATE POLICY "Users can create their own jobs" 
ON public.bulk_generation_jobs 
FOR INSERT 
WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own jobs" 
ON public.bulk_generation_jobs 
FOR UPDATE 
USING (auth.uid() = user_id);

CREATE POLICY "Users can delete their own jobs" 
ON public.bulk_generation_jobs 
FOR DELETE 
USING (auth.uid() = user_id);

-- Add trigger for updated_at
CREATE TRIGGER update_bulk_generation_jobs_updated_at
BEFORE UPDATE ON public.bulk_generation_jobs
FOR EACH ROW
EXECUTE FUNCTION public.update_updated_at_column();

-- Enable realtime for job progress updates
ALTER PUBLICATION supabase_realtime ADD TABLE public.bulk_generation_jobs;