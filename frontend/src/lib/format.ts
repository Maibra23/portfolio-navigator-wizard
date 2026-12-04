const isNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** sv-SE grouping with a " SEK" suffix ("50 000 SEK"). Whole kronor, except amounts under
 *  100 SEK that have a fractional part (e.g. courtage "39,50 SEK"). */
export function formatSEK(n: number | null | undefined): string {
  if (!isNum(n)) return '—';
  const decimals = Math.abs(n) >= 100 || Number.isInteger(n) ? 0 : 2;
  const s = new Intl.NumberFormat('sv-SE', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(n);
  return `${s} SEK`;
}

export function formatUSD(n: number | null | undefined, decimals = 2): string {
  if (!isNum(n)) return '—';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(n);
}

/** Input is a fraction: 0.12 → "12.0%". With signed, positives get "+" and negatives a true minus sign. */
export function formatPct(
  n: number | null | undefined,
  { signed = false, decimals = 1 }: { signed?: boolean; decimals?: number } = {},
): string {
  if (!isNum(n)) return '—';
  const pct = n * 100;
  const body = Math.abs(pct).toFixed(decimals);
  if (Number(body) === 0) return `${(0).toFixed(decimals)}%`;
  const sign = pct < 0 ? '\u2212' : signed ? '+' : '';
  return `${sign}${body}%`;
}

// Yahoo-style exchange suffix → quote currency. London quotes are in pence (GBp).
const SUFFIX_CURRENCY: Record<string, string> = {
  ST: 'SEK', OL: 'NOK', CO: 'DKK', HE: 'EUR', IC: 'ISK',
  AS: 'EUR', PA: 'EUR', DE: 'EUR', F: 'EUR', MI: 'EUR', MC: 'EUR', BR: 'EUR', LS: 'EUR', VI: 'EUR', IR: 'EUR',
  L: 'GBp', SW: 'CHF', TO: 'CAD', V: 'CAD', AX: 'AUD', HK: 'HKD', T: 'JPY',
};

/** Quote currency for a ticker from its exchange suffix; US listings (no suffix) are USD. Null when unknown. */
export function currencyForTicker(ticker: string): string | null {
  const dot = ticker.lastIndexOf('.');
  if (dot === -1) return 'USD';
  return SUFFIX_CURRENCY[ticker.slice(dot + 1).toUpperCase()] ?? null;
}

/** Price in the listing's own currency, e.g. "340.60 SEK" (no FX conversion). */
export function formatPrice(n: number | null | undefined, currency: string | null, { signed = false } = {}): string {
  if (!isNum(n)) return '—';
  const body = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(n));
  const sign = n < 0 ? '−' : signed && n > 0 ? '+' : '';
  return `${sign}${body}${currency ? ` ${currency}` : ''}`;
}

export function formatRatio(n: number | null | undefined, decimals = 2): string {
  if (!isNum(n)) return '—';
  return n.toFixed(decimals);
}
