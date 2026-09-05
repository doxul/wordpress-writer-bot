// Per-1M-token USD prices for the models we actually generate with.
// Used only for display in BulkJobHistory; never as a source of truth.
// Update these when provider pricing changes.
type Price = { in: number; out: number };

const PRICES: Record<string, Price> = {
  // Mistral
  'ministral-3b-latest':   { in: 0.04, out: 0.04 },
  'ministral-8b-latest':   { in: 0.10, out: 0.10 },
  'mistral-small-latest':  { in: 0.20, out: 0.60 },
  'mistral-large-latest':  { in: 2.00, out: 6.00 },
  'mistral-large-2512':    { in: 2.00, out: 6.00 },
  // DeepSeek
  'deepseek-v3':           { in: 0.27, out: 1.10 },
  'deepseek-chat':         { in: 0.27, out: 1.10 },
  'deepseek-v4-flash':     { in: 0.27, out: 1.10 },
  // Claude
  'claude-sonnet-4-20250514':  { in: 3.00, out: 15.00 },
  'claude-opus-4-20250514':    { in: 15.00, out: 75.00 },
  // OpenAI (rough)
  'gpt-5':       { in: 5.00, out: 15.00 },
  'gpt-5-mini':  { in: 0.30, out: 1.20 },
  'gpt-5-nano':  { in: 0.05, out: 0.40 },
};

function priceFor(model: string | null | undefined): Price {
  if (!model) return { in: 0, out: 0 };
  const key = model.replace(/^openai\//, '').replace(/^google\//, '');
  if (PRICES[key]) return PRICES[key];
  // Fuzzy fallbacks
  if (key.startsWith('ministral-3b')) return PRICES['ministral-3b-latest'];
  if (key.startsWith('ministral-8b')) return PRICES['ministral-8b-latest'];
  if (key.startsWith('mistral-large')) return PRICES['mistral-large-2512'];
  if (key.startsWith('claude-sonnet')) return PRICES['claude-sonnet-4-20250514'];
  if (key.startsWith('gpt-5-mini')) return PRICES['gpt-5-mini'];
  if (key.startsWith('gpt-5-nano')) return PRICES['gpt-5-nano'];
  if (key.startsWith('gpt-5')) return PRICES['gpt-5'];
  if (key.startsWith('deepseek')) return PRICES['deepseek-v3'];
  return { in: 0, out: 0 };
}

export function estimateCost(model: string | null | undefined, promptTokens: number, completionTokens: number): number {
  const p = priceFor(model);
  return (promptTokens / 1_000_000) * p.in + (completionTokens / 1_000_000) * p.out;
}

export function formatTokens(n: number): string {
  if (!n) return '0';
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1) + 'M';
  if (n >= 1_000) return (n / 1_000).toFixed(n >= 10_000 ? 0 : 1) + 'K';
  return String(n);
}

export function formatCost(usd: number): string {
  if (!usd) return '$0';
  if (usd < 0.01) return '<$0.01';
  if (usd < 1) return `$${usd.toFixed(3)}`;
  return `$${usd.toFixed(2)}`;
}
