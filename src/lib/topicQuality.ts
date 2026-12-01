import { supabase } from '@/integrations/supabase/client';

export type TopicVerdict = 'keep' | 'fixed' | 'removed';
export interface TopicReviewRow {
  original: string;
  cleaned: string;
  verdict: TopicVerdict;
  reason: string;
  include: boolean;
  id?: string;
}

const CHUNK = 100;
const PARALLEL = 3;

// Runs pasted or existing topics through the topic-quality function in chunks.
export async function checkTopicQuality(
  siteId: string,
  lines: { name: string; id?: string }[],
  niche: string,
  nicheNotes: string,
  onProgress?: (done: number, total: number) => void,
): Promise<{ rows: TopicReviewRow[]; aiErrors: number }> {
  const chunks: { name: string; id?: string }[][] = [];
  for (let i = 0; i < lines.length; i += CHUNK) chunks.push(lines.slice(i, i + CHUNK));
  const out: TopicReviewRow[][] = new Array(chunks.length);
  let done = 0;
  let aiErrors = 0;
  let next = 0;
  const worker = async () => {
    while (next < chunks.length) {
      const idx = next++;
      const chunk = chunks[idx];
      const { data, error } = await supabase.functions.invoke('topic-quality', {
        body: { siteId, niche, nicheNotes, lines: chunk.map((c) => c.name) },
      });
      const results = (!error && Array.isArray(data?.results)) ? data.results : null;
      if (!results || data?.aiError) aiErrors++;
      out[idx] = chunk.map((c, i) => {
        const r = results?.[i];
        const verdict: TopicVerdict = r?.verdict ?? 'keep';
        return {
          original: c.name,
          cleaned: r?.cleaned || c.name,
          verdict,
          reason: r?.reason || (results ? '' : 'not checked'),
          include: verdict !== 'removed',
          id: c.id,
        };
      });
      done += chunk.length;
      onProgress?.(done, lines.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, chunks.length) }, worker));
  return { rows: out.flat(), aiErrors };
}

export async function suggestNiche(siteId: string): Promise<string> {
  const { data } = await supabase.functions.invoke('topic-quality', { body: { siteId, suggestNiche: true } });
  return typeof data?.niche === 'string' ? data.niche : '';
}

export function reviewRowsCsv(rows: TopicReviewRow[]): string {
  const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
  return ['original,cleaned,verdict,reason', ...rows.map((r) => [r.original, r.cleaned, r.verdict, r.reason].map(esc).join(','))].join('\n');
}
