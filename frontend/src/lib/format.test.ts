import { describe, it, expect } from 'vitest';
import { formatSEK, formatPct, formatRatio, currencyForTicker, formatPrice } from './format';

const norm = (s: string) => s.replace(/\s/g, ' ');

describe('format', () => {
  it('formats SEK with sv-SE grouping', () => {
    expect(norm(formatSEK(1234567))).toBe('1 234 567 SEK');
    expect(norm(formatSEK(12.5))).toBe('12,50 SEK');
  });
  it('formats percents from fractions, optionally signed', () => {
    expect(formatPct(0.12)).toBe('12.0%');
    expect(formatPct(0.021, { signed: true })).toBe('+2.1%');
    expect(formatPct(-0.014, { signed: true })).toBe('\u22121.4%');
    expect(formatPct(undefined)).toBe('—');
  });
  it('formats ratios', () => {
    expect(formatRatio(1.23456)).toBe('1.23');
  });
  it('derives quote currency from the exchange suffix', () => {
    expect(currencyForTicker('AAPL')).toBe('USD');
    expect(currencyForTicker('BONEX.ST')).toBe('SEK');
    expect(currencyForTicker('CWR.L')).toBe('GBp');
    expect(currencyForTicker('X.ZZ')).toBeNull();
    expect(formatPrice(340.6, 'SEK')).toBe('340.60 SEK');
    expect(formatPrice(-1.5, 'USD', { signed: true })).toBe('−1.50 USD');
  });
});
