import { test, expect } from 'bun:test';
import { trafficUrls } from './creatorTrafficUrls';
import { prependPick, sameSite, metadataUnchanged, alreadyHasProduct } from '../../supabase/functions/creator-insert/content';
import { matchCreatorProducts, type CreatorCandidate } from '../../supabase/functions/creator-insert/matching';
const pick = { id: 'watch-1', asin: 'B0DRV8Q9NF', title: 'OLEVS Men Watch', image_url: 'https://m.media-amazon.com/images/watch.jpg', affiliate_url: 'https://www.amazon.com/dp/B0DRV8Q9NF?tag=old-20&campaignId=accepted', features: ['Stainless steel case'] };
const now = Date.parse('2026-12-06T13:12:00Z');
const candidate: CreatorCandidate = { ...pick, audience_tags: ['men'], keywords: ['watch'], active: true, commission_pct: null, ends_at: null, use_count: 0, campaign: { commission_pct: 50, starts_at: '2026-12-06', ends_at: '2027-01-03', archived: false, site_ids: ['browens','dianns','meyers','pepper','souvenirs'] } };
test('traffic CSV scans only uploaded full URLs in supplied order and deduplicates tracking variants', () => {
 expect(trafficUrls('Page,Views\n"https://www.browensgifts.com/gifts-for-men/?utm_source=ga",900\nhttps://diannsgifts.com/gifts-for-dad/,700\nhttps://browensgifts.com/gifts-for-men/,1')).toEqual(['https://www.browensgifts.com/gifts-for-men/', 'https://diannsgifts.com/gifts-for-dad/']);
});
test('relative analytics paths cannot silently scan another site', () => { expect(() => trafficUrls('Landing page,Views\n/gifts-for-men/,20')).toThrow('full post URLs'); });
test('selected Browens site prefixes CSV slugs in supplied traffic order', () => {
 expect(trafficUrls('Slug,Views\ngifts-for-men,900\n/gifts-for-dad/,700', 'https://browensgifts.com')).toEqual(['https://browensgifts.com/gifts-for-men', 'https://browensgifts.com/gifts-for-dad/']);
});
test('analytics path column ignores other report fields and deduplicates tracking', () => {
 expect(trafficUrls('Title,Landing page + query string,Views\nGifts-for-women,/gifts-for-men/?utm_source=ga,900\nDad,/gifts-for-dad/,700\nRepeat,/gifts-for-men/,3', 'https://www.browensgifts.com/')).toEqual(['https://www.browensgifts.com/gifts-for-men/', 'https://www.browensgifts.com/gifts-for-dad/']);
});
test('selected site prevents cross-site URLs and protocol-relative redirects', () => {
 expect(() => trafficUrls('https://diannsgifts.com/gifts-for-men/', 'https://browensgifts.com')).toThrow('another website');
 expect(() => trafficUrls('Slug\n//evil.test/post\njavascript:alert(1)', 'https://browensgifts.com')).toThrow('No post slugs');
});
test('pasted slug lists and one-word CSV slugs use the selected website', () => {
 expect(trafficUrls('/gifts-for-men/\ngifts-for-dad', 'browensgifts.com')).toEqual(['https://browensgifts.com/gifts-for-men/', 'https://browensgifts.com/gifts-for-dad']);
 expect(trafficUrls('Slug,Views\nwatches,42', 'https://browensgifts.com')).toEqual(['https://browensgifts.com/watches']);
});
test('each requested gift site accepts its own URLs but rejects lookalike domains', () => {
 for (const domain of ['browensgifts.com','diannsgifts.com','meyersgifts.com','peppergifts.com','mygiftsandsouvenirs.com']) { expect(sameSite(`https://www.${domain}/gifts-for-men/`, domain)).toBe(true); expect(sameSite(`https://${domain}.evil.test/gifts-for-men/`, domain)).toBe(false); }
});
test('prepending retains every original product and internal link without replacement', () => {
 const original = '<p>Original intro <a href="/gifts-for-dad/">dad</a></p><div class="product-block-flex">Existing first product</div><p>Original conclusion</p>';
 const result = prependPick(original, pick, 'sologifts0f-20');
 expect(result.replace(/<!-- wp:html -->[\s\S]*?<!-- \/wp:html -->\n/, '')).toBe(original);
 expect(result.indexOf('creator-featured:watch-1')).toBeLessThan(result.indexOf('Existing first product'));
});
test('inserted links use each site tag and retain the campaign identifier', () => {
 for (const tag of ['sologifts0f-20','diannsgifts04-20','meyersgift-20','peppergifts-20','souvenirs03-20']) { const result = prependPick('original', pick, tag); expect(result).toContain(`tag=${tag}&amp;campaignId=accepted`); expect(result).not.toContain('tag=old-20'); }
});
test('same ASIN is never inserted twice', () => { expect(alreadyHasProduct('<a href="https://www.amazon.com/dp/B0DRV8Q9NF?tag=x">Watch</a>', pick.asin)).toBe(true); expect(() => prependPick(prependPick('original', pick, 'sologifts0f-20'), pick, 'sologifts0f-20')).toThrow('already contains'); });
test('missing affiliate tag prevents insertion', () => { expect(() => prependPick('original', pick, '')).toThrow('affiliate tag'); });
test('adult men watches match general men/dad gifts but not women, children or unrelated birdwatchers', () => {
 for (const topic of ['gifts for men','gifts for father','gifts for uncle','gifts for watch lovers']) expect(matchCreatorProducts(topic, [candidate], now, 'browens')).toHaveLength(1);
 for (const topic of ['gifts for women','gifts for 1 year old boy','gifts for bird watchers','homemade gifts for men']) expect(matchCreatorProducts(topic, [candidate], now, 'browens')).toHaveLength(0);
});
test('expired campaign products never match an existing post', () => { expect(matchCreatorProducts('gifts for men', [candidate], Date.parse('2027-01-04'), 'browens')).toHaveLength(0); });
test('highest commission matching product is the first pick', () => { expect(matchCreatorProducts('gifts for men', [{ ...candidate, id: 'low', asin: 'B000AYYIYU', commission_pct: 20 }, candidate], now, 'browens')[0].id).toBe('watch-1'); });
test('all protected WordPress metadata must read back unchanged', () => {
 const meta = { title: 'Gifts for men', slug: 'gifts-for-men', link: 'https://browensgifts.com/gifts-for-men/', date: '2026-01-01', author: 4, featured_media: 80, status: 'publish' };
 expect(metadataUnchanged(meta, { ...meta })).toBe(true);
 for (const key of Object.keys(meta)) expect(metadataUnchanged(meta, { ...meta, [key]: 'changed' })).toBe(false);
});
