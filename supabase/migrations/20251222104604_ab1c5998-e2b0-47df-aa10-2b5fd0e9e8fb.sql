-- Drop the old status check constraint
ALTER TABLE public.posts DROP CONSTRAINT IF EXISTS posts_status_check;

-- Add new constraint that includes 'error' status
ALTER TABLE public.posts ADD CONSTRAINT posts_status_check 
CHECK (status IN ('draft', 'ready', 'scheduled', 'published', 'generating', 'error'));