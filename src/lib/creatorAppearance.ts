/** WordPress resolves its stable ID link to the post's current permalink. */
export function wordpressAppearanceUrl(siteUrl: string, wordpressPostId: number | null): string | null {
  if (!wordpressPostId || !Number.isSafeInteger(wordpressPostId) || wordpressPostId < 1) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(siteUrl) ? siteUrl : `https://${siteUrl}`);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null;
    url.search = '';
    url.hash = '';
    if (!url.pathname.endsWith('/')) url.pathname += '/';
    url.searchParams.set('p', String(wordpressPostId));
    return url.href;
  } catch { return null; }
}