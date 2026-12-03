/// <reference types="bun" />
import { expect, it, mock } from 'bun:test';

const requests: string[][] = [];
mock.module('@/integrations/supabase/client', () => ({
  supabase: {
    functions: {
      invoke: async (_name: string, options: { body: { lines: string[] } }) => {
        const lines = options.body.lines;
        requests.push(lines);
        return {
          error: null,
          data: { results: lines.map((name) => ({ cleaned: name, verdict: 'keep', reason: '' })) },
        };
      },
    },
  },
}));

const { checkTopicQuality } = await import('./topicQuality');

it('reviews a 2,476-topic upload in ordered batches of at most 8 without losing topics', async () => {
  requests.length = 0;
  const lines = Array.from({ length: 2476 }, (_, i) => ({ name: `gifts for recipient ${i}`, id: String(i) }));
  const progress: number[] = [];
  const result = await checkTopicQuality('afe916b7-d3ee-4c48-85a0-a6ca50f8ce68', lines, 'Gifts', '', (done) => progress.push(done));
  expect(requests).toHaveLength(310);
  expect(requests.slice(0, -1).every((chunk) => chunk.length === 8)).toBe(true);
  expect(requests.at(-1)).toHaveLength(4);
  expect(requests.flat()).toEqual(lines.map((line) => line.name));
  expect(result.rows.map((row) => row.id)).toEqual(lines.map((line) => line.id));
  expect(result.aiErrors).toBe(0);
  expect(progress.at(-1)).toBe(2476);
});
it('re-checks keywords from a failed group in smaller groups until each has an AI verdict', async () => {
  const { supabase } = await import('@/integrations/supabase/client');
  const original = supabase.functions.invoke;
  const sizes: number[] = [];
  let calls = 0;
  (supabase.functions as any).invoke = async (_n: string, o: { body: { lines: string[] } }) => {
    sizes.push(o.body.lines.length);
    calls++;
    if (calls === 1) return { error: new Error('timeout'), data: null };
    return { error: null, data: { results: o.body.lines.map((name, i) => ({ cleaned: name, verdict: 'keep', reason: calls === 2 && i === 0 ? 'retry' : '' })) } };
  };
  const lines = Array.from({ length: 8 }, (_, i) => ({ name: `gifts for nurse ${i}` }));
  const result = await checkTopicQuality('site', lines, 'gifts', '', undefined, async () => {});
  (supabase.functions as any).invoke = original;
  expect(sizes).toEqual([8, 8, 1]);
  expect(result.aiErrors).toBe(0);
  expect(result.rows).toHaveLength(8);
  expect(result.rows.every((r) => !/not ai-checked|retry/i.test(r.reason))).toBe(true);
});

it('reports unchecked keywords when the AI stays down after every retry', async () => {
  const { supabase } = await import('@/integrations/supabase/client');
  const original = supabase.functions.invoke;
  (supabase.functions as any).invoke = async () => ({ error: new Error('down'), data: null });
  const result = await checkTopicQuality('site', [{ name: 'gifts for mom' }, { name: 'gifts for dad' }], 'gifts', '', undefined, async () => {});
  (supabase.functions as any).invoke = original;
  expect(result.aiErrors).toBe(2);
  expect(result.rows).toHaveLength(0);
});
