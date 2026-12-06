// Amazon Creators API (replacement for the retired PA-API 5.0).
// OAuth client-credentials token (cached ~1h) + catalog/v1/searchItems.

export interface CreatorsProduct {
  asin: string;
  title: string;
  imageUrl: string;
  detailPageUrl: string;
  price: string;
  features: string[];
  isPrime: boolean;
  /** Live Amazon deal on this listing (badge such as "Cyber Monday Deal", end time, % off). */
  deal?: { badge?: string; endTime?: string; savingsPct?: number };
  productGroup?: string;
  available?: boolean;
}

/** Set once Amazon rejects the deal resource, so later searches skip it. */
let dealsUnsupported = false;

const LWA_TOKEN: Record<string, string> = {
  '3.1': 'https://api.amazon.com/auth/o2/token',
  '3.2': 'https://api.amazon.co.uk/auth/o2/token',
  '3.3': 'https://api.amazon.co.jp/auth/o2/token',
};
const COGNITO_TOKEN: Record<string, string> = {
  '2.1': 'https://creatorsapi.auth.us-east-1.amazoncognito.com/oauth2/token',
  '2.2': 'https://creatorsapi.auth.eu-south-2.amazoncognito.com/oauth2/token',
  '2.3': 'https://creatorsapi.auth.us-west-2.amazoncognito.com/oauth2/token',
};

let cached: { token: string; exp: number; key: string } | null = null;

export function creatorsConfigured(): boolean {
  return !!(Deno.env.get('AMAZON_CREATORS_CREDENTIAL_ID') && Deno.env.get('AMAZON_CREATORS_CREDENTIAL_SECRET'));
}

function version(): string {
  return (Deno.env.get('AMAZON_CREATORS_VERSION') || '3.1').trim();
}

async function getToken(): Promise<string> {
  const id = Deno.env.get('AMAZON_CREATORS_CREDENTIAL_ID')?.trim();
  const secret = Deno.env.get('AMAZON_CREATORS_CREDENTIAL_SECRET')?.trim();
  if (!id || !secret) throw new Error('Amazon credentials are not configured');
  const v = version();
  const key = `${id}|${v}`;
  if (cached && cached.key === key && cached.exp > Date.now() + 60_000) return cached.token;

  let res: Response;
  if (v.startsWith('2.')) {
    res = await fetch(COGNITO_TOKEN[v] || COGNITO_TOKEN['2.1'], {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'client_credentials', client_id: id, client_secret: secret, scope: 'creatorsapi/default' }),
    });
  } else {
    res = await fetch(LWA_TOKEN[v] || LWA_TOKEN['3.1'], {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ grant_type: 'client_credentials', client_id: id, client_secret: secret, scope: 'creatorsapi::default' }),
    });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    throw new Error(`Creators API token error ${res.status}: ${data.error_description || data.error || 'unknown'}`);
  }
  cached = { token: data.access_token, exp: Date.now() + (Number(data.expires_in) || 3600) * 1000, key };
  return cached.token;
}

export function mapCreatorsItems(data: any): CreatorsProduct[] {
  const items = data?.searchResult?.items || data?.itemsResult?.items || [];
  return items.map((item: any) => {
    const listing = item.offersV2?.listings?.[0];
    const img = item.images?.primary;
    return {
      asin: item.asin,
      title: item.itemInfo?.title?.displayValue || 'Unknown Product',
      imageUrl: img?.large?.url || img?.hiRes?.url || img?.medium?.url || '',
      detailPageUrl: item.detailPageURL || '',
      price: listing?.price?.money?.displayAmount || listing?.price?.displayAmount || 'Price not available',
      features: item.itemInfo?.features?.displayValues || [],
      isPrime: !!(listing?.deliveryInfo?.isPrimeEligible),
      deal: mapDeal(listing),
      productGroup: item.itemInfo?.classifications?.productGroup?.displayValue || '',
      available: listing?.availability?.type === 'NOW' || /in stock|available now/i.test(listing?.availability?.message || ''),
    };
  });
}

export function mapDeal(listing: any): CreatorsProduct['deal'] {
  const d = listing?.dealDetails;
  const pct = Number(listing?.price?.savings?.percentage);
  if (!d && !(pct > 0)) return undefined;
  return {
    badge: d?.badge || undefined,
    endTime: d?.endTime || undefined,
    savingsPct: pct > 0 ? pct : undefined,
  };
}

export async function creatorsSearch(opts: {
  keywords: string; partnerTag: string; itemCount?: number; itemPage?: number; searchIndex?: string; sortBy?: string; minPrice?: number; maxPrice?: number;
}): Promise<{ ok: boolean; status: number; data: any; products: CreatorsProduct[] }> {
  const token = await getToken();
  const v = version();
  const auth = v.startsWith('2.') ? `Bearer ${token}, Version ${v}` : `Bearer ${token}`;
  const base = ['images.primary.large', 'itemInfo.title', 'itemInfo.features', 'offersV2.listings.price'];
  const send = (resources: string[]) => fetch('https://creatorsapi.amazon/catalog/v1/searchItems', {
    method: 'POST',
    headers: { 'Authorization': auth, 'Content-Type': 'application/json', 'x-marketplace': 'www.amazon.com' },
    body: JSON.stringify({
      keywords: opts.keywords,
      partnerTag: opts.partnerTag,
      marketplace: 'www.amazon.com',
      searchIndex: opts.searchIndex || 'All',
      itemCount: Math.min(opts.itemCount ?? 10, 10),
      itemPage: Math.max(1, Math.min(opts.itemPage ?? 1, 10)),
      ...(opts.sortBy ? { sortBy: opts.sortBy } : {}),
      ...(opts.minPrice ? { minPrice: opts.minPrice } : {}),
      ...(opts.maxPrice ? { maxPrice: opts.maxPrice } : {}),
      resources,
    }),
  });
  let res = await send(dealsUnsupported ? base : [...base, 'offersV2.listings.dealDetails']);
  if (res.status === 400 && !dealsUnsupported) {
    const peek = await res.clone().text().catch(() => '');
    // Deal data is optional: if Amazon rejects that resource, search again without it.
    if (/resource/i.test(peek)) { dealsUnsupported = true; console.warn('Creators API rejected dealDetails; continuing without deals'); res = await send(base); }
  }
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data, products: res.ok ? mapCreatorsItems(data) : [] };
}

/** Exact ASIN lookup; do not substitute search results for an accepted campaign item. */
export async function creatorsGetItems(asins: string[], partnerTag: string): Promise<CreatorsProduct[]> {
  if (!asins.length) return [];
  if (asins.length > 10 || asins.some((a) => !/^[A-Z0-9]{10}$/.test(a))) throw new Error('GetItems accepts 1–10 valid ASINs');
  const token = await getToken();
  const v = version();
  const response = await fetch('https://creatorsapi.amazon/catalog/v1/getItems', {
    method: 'POST', signal: AbortSignal.timeout(10000),
    headers: { Authorization: v.startsWith('2.') ? `Bearer ${token}, Version ${v}` : `Bearer ${token}`, 'Content-Type': 'application/json', 'x-marketplace': 'www.amazon.com' },
    body: JSON.stringify({ itemIds: asins, partnerTag, marketplace: 'www.amazon.com', resources: ['images.primary.large', 'itemInfo.title', 'itemInfo.features', 'itemInfo.classifications', 'offersV2.listings.price', 'offersV2.listings.availability'] }),
  });
  if (!response.ok) throw new Error(`Amazon product lookup failed (${response.status}); retry later`);
  return mapCreatorsItems(await response.json());
}
