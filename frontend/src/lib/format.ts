const isNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** sv-SE grouping with a " SEK" suffix; 0 decimals at or above 1 000, otherwise 2. */
export function formatSEK(n: number | null | undefined): string {
  if (!isNum(n)) return '—';
  const decimals = Math.abs(n) >= 1000 ? 0 : 2;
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

export function formatRatio(n: number | null | undefined, decimals = 2): string {
  if (!isNum(n)) return '—';
  return n.toFixed(decimals);
}
