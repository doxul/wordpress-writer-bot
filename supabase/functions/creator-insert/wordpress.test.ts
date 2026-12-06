import { test, expect } from 'bun:test';
import { canonicalRestRedirect, wordpressRequest } from './wordpress';
test('Browens www redirect keeps the exact approved post REST path and query', () => {
 const current = new URL('https://browensgifts.com/wp-json/wp/v2/posts?slug=gifts-for-2-year-olds');
 expect(canonicalRestRedirect(current, 'https://www.browensgifts.com/wp-json/wp/v2/posts?slug=gifts-for-2-year-olds').href).toBe('https://www.browensgifts.com/wp-json/wp/v2/posts?slug=gifts-for-2-year-olds');
});
test('timed-out reads retry once with a fresh signal, including response body timeouts', async () => {
 const original = globalThis.fetch;
 try {
  for (const bodyTimeout of [false, true]) {
   const signals: AbortSignal[] = []; let calls = 0;
   globalThis.fetch = (async (_url: any, init: any) => {
    signals.push(init.signal); calls++;
    if (calls === 1) {
     if (bodyTimeout) return { ok: true, status: 200, json: async () => { throw new DOMException('Signal timed out.', 'TimeoutError'); } };
     throw new DOMException('Signal timed out.', 'TimeoutError');
    }
    return Response.json([{ id: 321 }]);
   }) as typeof fetch;
   expect(await wordpressRequest(new URL('https://browensgifts.com'), 'test', 'posts')).toEqual([{ id: 321 }]);
   expect(calls).toBe(2); expect(signals[0]).not.toBe(signals[1]);
  }
 } finally { globalThis.fetch = original; }
});
test('read retries are bounded and exhausted timeouts report an actionable failure', async () => {
 const original = globalThis.fetch; let calls = 0;
 try {
  globalThis.fetch = (async () => { calls++; throw new DOMException('Signal timed out.', 'TimeoutError'); }) as typeof fetch;
  await expect(wordpressRequest(new URL('https://browensgifts.com'), 'test', 'posts')).rejects.toThrow('Please scan this URL again');
  expect(calls).toBe(2);
 } finally { globalThis.fetch = original; }
});
test('an exhausted operation budget never starts another WordPress request', async () => {
 const original = globalThis.fetch; let calls = 0;
 try {
  globalThis.fetch = (async () => { calls++; return Response.json({}); }) as typeof fetch;
  await expect(wordpressRequest(new URL('https://browensgifts.com'), 'test', 'posts', undefined, Date.now() - 1)).rejects.toThrow('Please scan this URL again');
  expect(calls).toBe(0);
 } finally { globalThis.fetch = original; }
});
test('timed-out content writes are never blindly retried', async () => {
 const original = globalThis.fetch; let calls = 0;
 try {
  globalThis.fetch = (async () => { calls++; throw new DOMException('Signal timed out.', 'TimeoutError'); }) as typeof fetch;
  await expect(wordpressRequest(new URL('https://browensgifts.com'), 'test', 'posts/321', { content: 'new' })).rejects.toThrow('check the post before writing again');
  expect(calls).toBe(1);
 } finally { globalThis.fetch = original; }
});
test('temporary gateway read errors retry once but refused access never retries', async () => {
 const original = globalThis.fetch;
 try {
  for (const status of [401,403,429,502,503,504]) {
   let calls = 0;
   globalThis.fetch = (async () => { calls++; return calls === 1 ? new Response('', { status }) : Response.json({ id: 321 }); }) as typeof fetch;
   const request = wordpressRequest(new URL('https://browensgifts.com'), 'test', 'posts/321');
   if (status >= 500) { expect(await request).toEqual({ id: 321 }); expect(calls).toBe(2); }
   else { await expect(request).rejects.toThrow(`(${status})`); expect(calls).toBe(1); }
  }
 } finally { globalThis.fetch = original; }
});
test('credentials cannot follow foreign hosts, changed endpoints or insecure redirects', () => {
 const current = new URL('https://browensgifts.com/wp-json/wp/v2/posts/321');
 for (const url of ['https://evil.test/wp-json/wp/v2/posts/321','https://browensgifts.com.evil.test/wp-json/wp/v2/posts/321','https://www.browensgifts.com/wp-json/wp/v2/posts/322','https://www.browensgifts.com/wp-json/wp/v2/posts/321?changed=1','http://www.browensgifts.com/wp-json/wp/v2/posts/321']) expect(() => canonicalRestRedirect(current,url)).toThrow('approved secure endpoint');
});