import { test, expect } from 'bun:test';
import { canonicalRestRedirect } from './wordpress';
test('Browens www redirect keeps the exact approved post REST path and query', () => {
 const current = new URL('https://browensgifts.com/wp-json/wp/v2/posts?slug=gifts-for-2-year-olds');
 expect(canonicalRestRedirect(current, 'https://www.browensgifts.com/wp-json/wp/v2/posts?slug=gifts-for-2-year-olds').href).toBe('https://www.browensgifts.com/wp-json/wp/v2/posts?slug=gifts-for-2-year-olds');
});
test('credentials cannot follow foreign hosts, changed endpoints or insecure redirects', () => {
 const current = new URL('https://browensgifts.com/wp-json/wp/v2/posts/321');
 for (const url of ['https://evil.test/wp-json/wp/v2/posts/321','https://browensgifts.com.evil.test/wp-json/wp/v2/posts/321','https://www.browensgifts.com/wp-json/wp/v2/posts/322','https://www.browensgifts.com/wp-json/wp/v2/posts/321?changed=1','http://www.browensgifts.com/wp-json/wp/v2/posts/321']) expect(() => canonicalRestRedirect(current,url)).toThrow('approved secure endpoint');
});