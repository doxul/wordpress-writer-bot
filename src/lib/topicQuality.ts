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

// Llama 3.3 70B needs ~3s per topic; 8-topic chunks stay well inside the 40-second AI deadline.
const CHUNK = 8;
const PARALLEL = 4;
// Failed keywords are re-sent in smaller groups after a pause; every keyword must get an AI verdict.
const RETRY_SIZES = [8, 4, 1];
const RETRY_DELAYS_MS = [2000, 5000, 10000];

type Line = { name: string; id?: string };
type Result = { cleaned?: string; verdict?: TopicVerdict; reason?: string };

async function runChunks(siteId: string, niche: string, nicheNotes: string, items: Line[], size: number,
  onChecked: (line: Line, r: Result) => void, onFailed: (line: Line) => void) {
  const chunks: Line[][] = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  let next = 0;
  const worker = async () => {
    while (next < chunks.length) {
      const chunk = chunks[next++];
      let results: Result[] | null = null;
      try {
        const { data, error } = await supabase.functions.invoke('topic-quality', {
          body: { siteId, niche, nicheNotes, lines: chunk.map((c) => c.name) },
        });
        results = !error && Array.isArray(data?.results) && data.results.length === chunk.length ? data.results : null;
      } catch { results = null; }
      chunk.forEach((c, i) => {
        const r = results?.[i];
        if (!r || r.reason === 'retry' || r.reason?.startsWith('not AI-checked')) onFailed(c); else onChecked(c, r);
      });
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, chunks.length) }, worker));
}

// Runs pasted or existing topics through the AI keyword check; `aiErrors` counts keywords that never got a verdict.
export async function checkTopicQuality(
  siteId: string,
  lines: Line[],
  niche: string,
  nicheNotes: string,
  onProgress?: (done: number, total: number, retrying?: number) => void,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<{ rows: TopicReviewRow[]; aiErrors: number }> {
  const checked = new Map<Line, Result>();
  let failed: Line[] = [];
  const onChecked = (line: Line, r: Result) => { checked.set(line, r); onProgress?.(checked.size, lines.length); };
  const onFailed = (line: Line) => { failed.push(line); };
  await runChunks(siteId, niche, nicheNotes, lines, CHUNK, onChecked, onFailed);
  for (let round = 0; round < RETRY_SIZES.length && failed.length; round++) {
    const again = failed; failed = [];
    onProgress?.(checked.size, lines.length, again.length);
    await sleep(RETRY_DELAYS_MS[round]);
    await runChunks(siteId, niche, nicheNotes, again, RETRY_SIZES[round], onChecked, onFailed);
  }
  const rows = lines.filter((l) => checked.has(l)).map((c) => {
    const r = checked.get(c)!;
    const verdict: TopicVerdict = r.verdict ?? 'keep';
    return { original: c.name, cleaned: r.cleaned || c.name, verdict, reason: r.reason || '', include: verdict !== 'removed', id: c.id };
  });
  return { rows, aiErrors: failed.length };
}

export async function suggestNiche(siteId: string): Promise<string> {
  const { data } = await supabase.functions.invoke('topic-quality', { body: { siteId, suggestNiche: true } });
  return typeof data?.niche === 'string' ? data.niche : '';
}

export type FinalVerdict = 'keep' | 'fixed' | 'removed';
/** What the user finally decided: an unticked row counts as rejected; a re-included rejected row counts as kept. */
export function finalVerdict(r: TopicReviewRow): FinalVerdict {
  if (!r.include) return 'removed';
  if (r.verdict === 'removed') return r.cleaned && r.cleaned !== r.original ? 'fixed' : 'keep';
  return r.verdict;
}

export function reviewCounts(rows: TopicReviewRow[]) {
  const c = { keep: 0, fixed: 0, removed: 0 };
  for (const r of rows) c[finalVerdict(r)]++;
  return c;
}

/** CSV with separate Kept, Fixed and Rejected sections. */
export function reviewRowsCsv(rows: TopicReviewRow[]): string {
  const esc = (s: string) => `"${(s ?? '').replace(/"/g, '""')}"`;
  const out: string[] = [];
  const sections: [FinalVerdict, string][] = [['keep', 'KEPT'], ['fixed', 'FIXED'], ['removed', 'REJECTED']];
  for (const [v, title] of sections) {
    const list = rows.filter((r) => finalVerdict(r) === v);
    if (out.length) out.push('');
    out.push(`${esc(`${title} (${list.length})`)}`);
    out.push('original,cleaned,reason');
    for (const r of list) out.push([r.original, v === 'removed' ? '' : r.cleaned, r.reason].map(esc).join(','));
  }
  return out.join('\n');
}

export interface TopicReviewRecord {
  id: string; site_id: string; mode: string; rows: TopicReviewRow[];
  kept_count: number; fixed_count: number; rejected_count: number; ai_unchecked: number;
  status: string; created_at: string;
}

const countCols = (rows: TopicReviewRow[]) => {
  const c = reviewCounts(rows);
  return { kept_count: c.keep, fixed_count: c.fixed, rejected_count: c.removed };
};

export async function saveReview(siteId: string, mode: 'add' | 'cleanup', rows: TopicReviewRow[], aiUnchecked: number): Promise<string | null> {
  const { data, error } = await supabase.from('topic_quality_reviews')
    .insert({ site_id: siteId, mode, rows: rows as never, ai_unchecked: aiUnchecked, ...countCols(rows) })
    .select('id').single();
  return error ? null : data.id;
}

export async function updateReview(id: string, rows: TopicReviewRow[], status: 'confirmed' | 'cancelled') {
  await supabase.from('topic_quality_reviews').update({ rows: rows as never, status, ...countCols(rows) }).eq('id', id);
}

export async function listReviews(siteId: string): Promise<TopicReviewRecord[]> {
  const { data, error } = await supabase.from('topic_quality_reviews').select('*').eq('site_id', siteId).order('created_at', { ascending: false }).limit(50);
  if (error) throw error;
  return (data ?? []) as unknown as TopicReviewRecord[];
}

export async function deleteReview(id: string) {
  await supabase.from('topic_quality_reviews').delete().eq('id', id);
}

export function downloadCsv(name: string, csv: string) {
  const blob = new Blob([csv], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
}
