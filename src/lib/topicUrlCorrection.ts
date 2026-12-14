import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { renameTarget } from '../../supabase/functions/_shared/plural-topics';
export async function requestUrlCorrection(siteId: string, oldSlug: string, topic: string) {
  if (!renameTarget(oldSlug, topic)) return;
  return retryUrlCorrection(siteId, oldSlug, topic);
}
// Retries a recorded change as-is; the server decides whether a write is still needed.
export async function retryUrlCorrection(siteId: string, oldSlug: string, topic: string) {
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
