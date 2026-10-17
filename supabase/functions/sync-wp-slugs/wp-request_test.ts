import { assertEquals, assertRejects } from 'https://deno.land/std@0.168.0/testing/asserts.ts';
import { fetchWpPage, normalizeWpUrl } from './wp-request.ts';

Deno.test('Power Net Worth uses its www address without changing other sites', () => {
  assertEquals(normalizeWpUrl('powernetworth.com'), 'https://www.powernetworth.com/');
  assertEquals(normalizeWpUrl('https://example.com/blog'), 'https://example.com/blog/');
});

Deno.test('WordPress requests send a browser header and include all five statuses', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const url = new URL(String(input));
    assertEquals(url.searchParams.get('status'), 'publish,future,draft,pending,private');
    const headers = new Headers(init && 'headers' in init ? init.headers : undefined);
    assertEquals(headers.get('User-Agent')?.startsWith('Mozilla/5.0'), true);
    assertEquals(headers.get('Authorization'), 'Basic test');
    return Promise.resolve(new Response(JSON.stringify([{ id: 1, slug: 'test' }]), { headers: { 'X-WP-Total': '5734' } }));
  };
  try { assertEquals((await fetchWpPage('https://www.powernetworth.com/', 'test', 1)).totalEstimated, 5734); }
  finally { globalThis.fetch = original; }
});

Deno.test('Only WordPress invalid-page errors mean end of posts; firewall and other 400s fail', async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = () => Promise.resolve(new Response(JSON.stringify({ code: 'rest_post_invalid_page_number' }), { status: 400 }));
    assertEquals((await fetchWpPage('https://example.com/', 'test', 60)).posts.length, 0);
    globalThis.fetch = () => Promise.resolve(new Response('{}', { status: 400 }));
    await assertRejects(() => fetchWpPage('https://example.com/', 'test', 1), Error, 'HTTP 400');
    globalThis.fetch = () => Promise.resolve(new Response('blocked', { status: 403 }));
    await assertRejects(() => fetchWpPage('https://example.com/', 'test', 1), Error, 'firewall');
  } finally { globalThis.fetch = original; }
});