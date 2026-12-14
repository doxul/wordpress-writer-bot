import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { renameTarget } from '../../supabase/functions/_shared/plural-topics';
export async function requestUrlCorrection(siteId: string, oldSlug: string, topic: string) {
  if (!renameTarget(oldSlug, topic)) return;
  return retryUrlCorrection(siteId, oldSlug, topic);
}
// Retries a recorded change as-is; the server decides whether a write is still needed.
export async function retryUrlCorrection(siteId: string, oldSlug: string, topic: string) {
  return invoke({ site_id: siteId, old_slug: oldSlug, topic });
}
// Several live posts for one keyword: keeps one at the plural URL and redirects the others, one per call.
export async function consolidateUrls(siteId: string, topic: string) {
  let last: any;
  for (let i = 0; i < 5; i++) { last = await invoke({ action: 'consolidate', site_id: siteId, topic }); if (!last?.more) break; }
  return last;
}
export async function restoreMergedUrl(siteId: string, changeId: string) {
  return invoke({ action: 'restore', site_id: siteId, change_id: changeId });
}
async function invoke(body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke('topic-plural-url', { body });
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
