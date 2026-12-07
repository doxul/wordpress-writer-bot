// Short, readable product names for featured picks (mirrors the listicle naming rules: 3–8 words, names the item, no "gift").
const FILLER = new Set(['gift','gifts','for','men','man','women','woman','him','her','his','birthday','christmas','fathers','day','dad','husband','boyfriend','best','perfect','unique','cool','luxury','new','the','a','an','and','with','of','to','in','on','or']);
const tok = (s: string) => (s || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
const SMALL = new Set(['a','an','and','for','of','the','to','with','in','on','or','by','from','at','as']);
export const titleCase = (s: string) => s.replace(/\s+/g, ' ').trim().split(' ').map((w, i) => /\d|[a-z][A-Z]/.test(w) || /^[A-Z]{2,6}$/.test(w) ? w : i && SMALL.has(w.toLowerCase()) ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');

/** Accept a rewritten name only when it is 3–8 words, avoids "gift(s)" and keeps a real item word from Amazon's name. */
export function acceptName(candidate: string, amazonTitle: string): string | null {
  const c = (candidate || '').split('\n').map(l => l.trim()).find(Boolean)?.replace(/^(?:product\s*name|name)\s*:\s*/i, '').replace(/^["'*\s]+|["'*.\s]+$/g, '') || '';
  const w = tok(c); if (w.length < 3 || w.length > 8 || w.includes('gift') || w.includes('gifts')) return null;
  const src = new Set(tok(amazonTitle).map(x => x.replace(/s$/, '')));
  if (!w.some(x => !FILLER.has(x) && !/^\d/.test(x) && src.has(x.replace(/s$/, '')))) return null;
  return titleCase(c);
}

/** Deterministic fallback: Amazon's first phrase (before , | - ( or "for"), trimmed to six words. */
export function fallbackName(amazonTitle: string): string {
  let head = amazonTitle.split(/\s[|–—-]\s|[,|(\[]/)[0].replace(/\s+for\s+.*$/i, '').trim();
  const w = head.split(/\s+/); if (w.length > 6) head = w.slice(0, 6).join(' ');
  while (/\s(?:and|with|for|of|the|in|on|or|to)$/i.test(head)) head = head.replace(/\s\S+$/, '');
  return titleCase(head || amazonTitle.split(/\s+/).slice(0, 6).join(' '));
}

/** Llama 3.1 8B rewrites the name; unreadable or rule-breaking answers fall back to the trimmed Amazon name. */
export async function shortProductName(amazonTitle: string, postTitle: string, fetcher: typeof fetch = fetch): Promise<string> {
  const key = Deno.env.get('DEEPINFRA_API_KEY');
  if (key) try {
    const res = await fetcher('https://api.deepinfra.com/v1/openai/chat/completions', { method: 'POST', signal: AbortSignal.timeout(8000), headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ model: 'meta-llama/Meta-Llama-3.1-8B-Instruct', temperature: 0.3, max_tokens: 30, messages: [{ role: 'user', content: `Rewrite this Amazon product name as a short, clear product name of 3 to 6 words for a gift guide titled "${postTitle}". Say what the item is, keep the brand if short, no "gift", no keyword stuffing. Reply with the name only.\n\nAmazon name: ${amazonTitle}` }] }) });
    if (res.ok) { const ok = acceptName((await res.json())?.choices?.[0]?.message?.content || '', amazonTitle); if (ok) return ok; }
  } catch { /* fall back */ }
  return fallbackName(amazonTitle);
}
