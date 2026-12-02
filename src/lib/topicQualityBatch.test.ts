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

it('reviews a 2,476-topic upload in ordered batches of at most 30 without losing topics', async () => {
  requests.length = 0;
  const lines = Array.from({ length: 2476 }, (_, i) => ({ name: `gifts for recipient ${i}`, id: String(i) }));
  const progress: number[] = [];
  const result = await checkTopicQuality('afe916b7-d3ee-4c48-85a0-a6ca50f8ce68', lines, 'Gifts', '', (done) => progress.push(done));
  expect(requests).toHaveLength(83);
  expect(requests.slice(0, -1).every((chunk) => chunk.length === 30)).toBe(true);
  expect(requests.at(-1)).toHaveLength(16);
  expect(requests.flat()).toEqual(lines.map((line) => line.name));
  expect(result.rows.map((row) => row.id)).toEqual(lines.map((line) => line.id));
  expect(result.aiErrors).toBe(0);
  expect(progress.at(-1)).toBe(2476);
});