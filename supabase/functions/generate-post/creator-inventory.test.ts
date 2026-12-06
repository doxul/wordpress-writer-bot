import { test, expect, mock } from 'bun:test';
mock.module('../_shared/amazon-creators.ts', () => ({ creatorsGetItems: async () => [] }));
const { creatorInventoryForJob } = await import('./creator-inventory.ts');
const owner = 'current-session';
const site = 'browens';
const campaigns = [
 { id: 'watches', user_id: 'earlier-session', archived: false, ends_at: '2099-01-01', site_ids: [site] },
 { id: 'elsewhere', user_id: 'earlier-session', archived: false, ends_at: '2099-01-01', site_ids: ['other-site'] },
];
const products = [ { id: 'watch', campaign_id: 'watches', active: true, asin: 'B0DRV8Q9NF' }, { id: 'other', campaign_id: 'elsewhere', active: true } ];
function database(prioritize = true) {
 return { from(table: string) {
  const filters: ((row: any) => boolean)[] = []; let start = 0, end = 999, single = false;
  const q: any = {
   select: () => q, order: () => q,
   eq: (key: string, value: unknown) => { filters.push(r => r[key] === value); return q; },
   gt: (key: string, value: string) => { filters.push(r => r[key] > value); return q; },
   in: (key: string, values: string[]) => { filters.push(r => values.includes(r[key])); return q; },
   range: (a: number, b: number) => { start = a; end = b; return q; },
   single: () => { single = true; return q; },
   then: (resolve: any, reject: any) => {
    const rows = table === 'bulk_generation_jobs' ? [{ id: 'job', user_id: owner, site_id: site, prioritize_creator: prioritize }] : table === 'creator_campaigns' ? campaigns : products;
    const data = rows.filter(r => filters.every(f => f(r))).slice(start, end + 1);
    return Promise.resolve({ data: single ? data[0] : data, error: null }).then(resolve, reject);
   },
  }; return q;
 } };
}
test('authorized bulk job includes earlier-session watches only for its destination site', async () => {
 const result = await creatorInventoryForJob(database(), 'job', owner);
 expect(result.candidates.map(p => p.asin)).toEqual(['B0DRV8Q9NF']);
 expect(result.siteId).toBe(site);
});
test('another caller cannot access a bulk job campaign inventory', async () => {
 await expect(creatorInventoryForJob(database(), 'job', 'unrelated-session')).rejects.toThrow('Campaign access denied');
});
test('disabled campaign priority loads no campaign products', async () => {
 expect((await creatorInventoryForJob(database(false), 'job', owner)).candidates).toEqual([]);
});