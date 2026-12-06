import { test, expect } from 'bun:test';
import { parseCreatorCsv } from './creatorCsv';
import { creatorAffiliateUrl, parseCreatorLine, resolveCreatorLine } from '../../supabase/functions/_shared/creator-links';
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
test('link.amazon campaign links resolve through amzlinks.in to the exact watch', async () => {
  const calls: string[] = [];
  const fake = async (url: string) => {
    calls.push(url);
    return new Response(null, { status: 302, headers: { location: calls.length === 1 ? 'https://amzlinks.in/B0awZFNh9' : 'https://www.amazon.com/dp/B0DRV8Q9NF?tag=sologifts0f-20&campaignId=accepted' } });
  };
  const resolved = await resolveCreatorLine('https://link.amazon/B0awZFNh9', fake);
  expect(resolved.asin).toBe('B0DRV8Q9NF');
  expect(calls).toEqual(['https://link.amazon/B0awZFNh9', 'https://amzlinks.in/B0awZFNh9']);
});
test('Amazon HTTP product redirect is upgraded without making an HTTP request', async () => {
  const fake = async () => new Response(null, { status: 302, headers: { location: 'http://www.amazon.com/dp/B08N5WRWNW' } });
  expect((await resolveCreatorLine('https://a.co/abc', fake)).url).toBe('https://www.amazon.com/dp/B08N5WRWNW');
});
test('QTPie campaign links use qtpiegifts-20 and retain campaign identifiers', () => {
  const url = new URL(creatorAffiliateUrl('https://www.amazon.com/dp/B0DRV8Q9NF?tag=sologifts0f-20&tag=other-20&campaignId=accepted&linkId=original', 'B0DRV8Q9NF', 'qtpiegifts-20'));
  expect(url.searchParams.getAll('tag')).toEqual(['qtpiegifts-20']);
  expect(url.searchParams.get('campaignId')).toBe('accepted');
  expect(url.searchParams.get('linkId')).toBe('original');
});
test('Cody’s campaign links use its saved codysgifts-20 tag', () => {
  expect(new URL(creatorAffiliateUrl('https://www.amazon.com/dp/B0DRV8Q9NF?tag=qtpiegifts-20', 'B0DRV8Q9NF', 'codysgifts-20')).searchParams.get('tag')).toBe('codysgifts-20');
});
test('unsafe campaign destinations fall back to the exact ASIN on Amazon', () => {
  expect(creatorAffiliateUrl('https://evil.test/dp/B0DRV8Q9NF', 'B0DRV8Q9NF', 'qtpiegifts-20')).toBe('https://www.amazon.com/dp/B0DRV8Q9NF?tag=qtpiegifts-20');
});
test('malicious links and redirect hosts are rejected before fetching them', async () => {
  expect(parseCreatorLine('https://amazon.com.evil.test/dp/B08N5WRWNW').error).toBeTruthy();
  expect(parseCreatorLine('http://127.0.0.1/dp/B08N5WRWNW').error).toBeTruthy();
  expect(parseCreatorLine('https://user:pass@amazon.com/dp/B08N5WRWNW').error).toBeTruthy();
  let calls = 0;
  const fake = async () => { calls++; return new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/' } }); };
  expect((await resolveCreatorLine('https://amzn.to/abc', fake)).error).toBeTruthy(); expect(calls).toBe(1);
});