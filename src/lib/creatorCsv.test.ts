import { test, expect } from 'bun:test';
import { parseCreatorCsv } from './creatorCsv';
import { parseCreatorLine, resolveCreatorLine } from '../../supabase/functions/_shared/creator-links';
test('accepted CSV preserves ASIN, commission, end date and comma-separated keywords', () => {
  expect(parseCreatorCsv('asin,commission,end_date,campaign,keywords\nB08N5WRWNW,20,2027-01-01,Watches,"watch,men"')[0]).toEqual({ input: 'B08N5WRWNW', commission: '20', end_date: '2027-01-01', campaign: 'Watches', keywords: 'watch,men', audience: '' });
});
test('raw ASIN and full Amazon affiliate link resolve to same ASIN and retain tag', () => {
  expect(parseCreatorLine('b08n5wrwnw').asin).toBe('B08N5WRWNW');
  expect(parseCreatorLine('https://www.amazon.com/gp/product/B08N5WRWNW?tag=campaign-20')).toEqual({ asin: 'B08N5WRWNW', url: 'https://www.amazon.com/gp/product/B08N5WRWNW?tag=campaign-20' });
});
test('short affiliate link redirects to its product', async () => {
  const fake = async () => new Response(null, { status: 302, headers: { location: 'https://www.amazon.com/dp/B08N5WRWNW?tag=campaign-20' } });
  expect((await resolveCreatorLine('https://amzn.to/abc', fake)).asin).toBe('B08N5WRWNW');
});
test('malicious links and redirect hosts are rejected before fetching them', async () => {
  expect(parseCreatorLine('https://amazon.com.evil.test/dp/B08N5WRWNW').error).toBeTruthy();
  expect(parseCreatorLine('http://127.0.0.1/dp/B08N5WRWNW').error).toBeTruthy();
  expect(parseCreatorLine('https://user:pass@amazon.com/dp/B08N5WRWNW').error).toBeTruthy();
  let calls = 0;
  const fake = async () => { calls++; return new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/' } }); };
  expect((await resolveCreatorLine('https://amzn.to/abc', fake)).error).toBeTruthy(); expect(calls).toBe(1);
});