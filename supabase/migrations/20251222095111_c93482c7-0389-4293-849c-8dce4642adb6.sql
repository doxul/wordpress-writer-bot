-- Add unique constraint on user_id for ai_settings to enable upsert
ALTER TABLE public.ai_settings ADD CONSTRAINT ai_settings_user_id_unique UNIQUE (user_id);