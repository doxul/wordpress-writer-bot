ALTER TABLE public.topic_url_changes ADD COLUMN kind text NOT NULL DEFAULT 'rename';
ALTER TABLE public.topic_url_changes ADD CONSTRAINT topic_url_changes_kind_check CHECK (kind IN ('rename','merge'));
ALTER TABLE public.topic_url_changes DROP CONSTRAINT topic_url_changes_status_check;
ALTER TABLE public.topic_url_changes ADD CONSTRAINT topic_url_changes_status_check CHECK (status IN ('pending','applied','failed','restored'));