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
}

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
  const id = Deno.env.get('AMAZON_CREATORS_CREDENTIAL_ID')!.trim();
  const secret = Deno.env.get('AMAZON_CREATORS_CREDENTIAL_SECRET')!.trim();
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
    };
  });
}

export async function creatorsSearch(opts: {
  keywords: string; partnerTag: string; itemCount?: number; itemPage?: number; searchIndex?: string; sortBy?: string; minPrice?: number; maxPrice?: number;
}): Promise<{ ok: boolean; status: number; data: any; products: CreatorsProduct[] }> {
  const token = await getToken();
  const v = version();
  const auth = v.startsWith('2.') ? `Bearer ${token}, Version ${v}` : `Bearer ${token}`;
  const res = await fetch('https://creatorsapi.amazon/catalog/v1/searchItems', {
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
      resources: [
        'images.primary.large',
        'itemInfo.title',
        'itemInfo.features',
        'offersV2.listings.price',
      ],
    }),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data, products: res.ok ? mapCreatorsItems(data) : [] };
}
