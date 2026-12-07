import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { pluralRenameTarget } from '../../supabase/functions/_shared/plural-topics';
export async function correctPluralUrl(siteId: string, oldSlug: string, topic: string) {
  if (!pluralRenameTarget(oldSlug, topic)) return;
  const { data, error } = await supabase.functions.invoke('topic-plural-url', { body: { site_id: siteId, old_slug: oldSlug, topic } });
  if (error) {
    let message = error.message;
    if (error instanceof FunctionsHttpError) {
      const body = await error.context.json().catch(() => null);
      message = body?.error ?? message;
    }
    throw new Error(message);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}
