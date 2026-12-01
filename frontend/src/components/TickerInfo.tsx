import React, { useState, useEffect, useRef } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Progress } from '@/components/ui/progress';
import { Search, TrendingUp, TrendingDown, Info, Building2, Globe, Database } from 'lucide-react';
import { API_ENDPOINTS } from '@/config/api';
import { AreaChart, Area, XAxis, YAxis, ResponsiveContainer, Tooltip as RechartsTooltip } from 'recharts';
import { chartTheme } from '@/lib/chartTheme';
import { currencyForTicker, formatPrice } from '@/lib/format';
import { StatCard } from '@/components/app/StatCard';
import { SectionHeader } from '@/components/app/SectionHeader';
import { LoadingState } from '@/components/app/LoadingState';
import { ErrorPanel } from '@/components/app/ErrorPanel';
import { ProvenanceBadge } from '@/components/app/ProvenanceBadge';

interface TickerInfoData {
  ticker: string;
  company_name: string;
  sector: string;
  industry: string;
  country: string;
  exchange: string;
  current_price: number;
  price_change: number;
  price_change_pct: number;
  last_updated: string;
  data_points: number;
  cached: boolean;
  prices: number[];
  dates: string[];
  annualized_return?: number;
  risk?: number;
  sharpe_ratio?: number;
  max_drawdown?: number;
  var_95?: number;
  skewness?: number;
  kurtosis?: number;
}

export const TickerInfo: React.FC = () => {
  const [ticker, setTicker] = useState<string>('');
  const [tickerData, setTickerData] = useState<TickerInfoData | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [searchResults, setSearchResults] = useState<{ ticker: string; company_name: string; sector?: string }[]>([]);
  const [isSearching, setIsSearching] = useState<boolean>(false);
  const [isSuggestionsOpen, setIsSuggestionsOpen] = useState<boolean>(false);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);
  const searchCache = useRef<Record<string, { ticker: string; company_name: string; sector?: string }[]>>({});
  const MIN_QUERY_LEN = 2;
  const SEARCH_LIMIT = 8;
  const SEARCH_DEBOUNCE_MS = 150;

  // Common company-name → ticker aliases to handle rebrands or colloquial names
  const COMPANY_TO_TICKER_ALIASES: Record<string, string[]> = {
    'GOOGLE': ['GOOGL', 'GOOG'],
    'ALPHABET': ['GOOGL', 'GOOG'],
    'FACEBOOK': ['META'],
    'SQUARE': ['SQ'],
    'GOOGLE INC': ['GOOGL', 'GOOG'],
    'META PLATFORMS': ['META'],
    'APPLE': ['AAPL'],
    'MICROSOFT': ['MSFT'],
    'AMAZON': ['AMZN'],
    'TESLA': ['TSLA'],
    'NVIDIA': ['NVDA'],
  };

  const fetchTickerBySymbol = async (symbol: string): Promise<boolean> => {
    try {
      const response = await fetch(API_ENDPOINTS.TICKER_INFO(symbol));
      if (!response.ok) return false;
      const data = await response.json();
      setTickerData(data);
      setTicker(symbol);
      return true;
    } catch {
      return false;
    }
  };

  const fetchTickerInfo = async () => {
    const query = ticker.trim();
    if (!query) return;
    setLoading(true);
    setError(null);

    // Helper: resolve free-text/company name to a valid ticker via enhanced search
    const resolveTicker = async (q: string): Promise<string | null> => {
      try {
        const resp = await fetch(API_ENDPOINTS.TICKER_SEARCH(q, 1));
        if (!resp.ok) return null;
        const data = await resp.json();
        if (Array.isArray(data) && data.length > 0 && data[0].ticker) {
          return String(data[0].ticker);
        }
        return null;
      } catch {
        return null;
      }
    };

    try {
      // First try direct fetch assuming user typed a valid symbol
      const directSymbol = query.toUpperCase();
      // 1) Direct attempt
      let ok = await fetchTickerBySymbol(directSymbol);

      // 2) If failed, try alias map from company/common name
      if (!ok) {
        const aliasCandidates = COMPANY_TO_TICKER_ALIASES[directSymbol] || COMPANY_TO_TICKER_ALIASES[query.toUpperCase()] || [];
        for (const candidate of aliasCandidates) {
          ok = await fetchTickerBySymbol(candidate);
          if (ok) break;
        }
      }

      // 3) If still failed, resolve via enhanced search (same as Customize flow)
      if (!ok) {
        const resolved = await resolveTicker(query) || await resolveTicker(directSymbol);
        if (resolved) {
          ok = await fetchTickerBySymbol(resolved);
        }
      }

      if (!ok) {
        throw new Error('Ticker not found. Please select from suggestions.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred');
      setTickerData(null);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    fetchTickerInfo();
  };

  // Lightweight enhanced search (reuse backend endpoint used in Customize Your Portfolio)
  useEffect(() => {
    const q = ticker.trim();
    if (!q) {
      setSearchResults([]);
      setIsSuggestionsOpen(false);
      setHighlightedIndex(-1);
      return;
    }
    if (q.length < MIN_QUERY_LEN) {
      setSearchResults([]);
      setIsSuggestionsOpen(false);
      setHighlightedIndex(-1);
      return;
    }
    const controller = new AbortController();
    const doSearch = async () => {
      try {
        setIsSearching(true);
        const key = q.toLowerCase();
        if (searchCache.current[key]) {
          const cached = searchCache.current[key];
          setSearchResults(cached);
          setIsSuggestionsOpen(cached.length > 0);
          setHighlightedIndex(cached.length > 0 ? 0 : -1);
          setIsSearching(false);
          return;
        }
        const resp = await fetch(API_ENDPOINTS.TICKER_SEARCH(q, SEARCH_LIMIT), { signal: controller.signal });
        if (!resp.ok) {
          setSearchResults([]);
          setIsSuggestionsOpen(false);
          return;
        }
        const data = await resp.json();
        // Endpoint returns { results: [{ ticker, company_name, ... }] }; accept a bare list too
        const results = Array.isArray(data) ? data : Array.isArray(data?.results) ? data.results : [];
        setSearchResults(results);
        setIsSuggestionsOpen(results.length > 0);
        setHighlightedIndex(results.length > 0 ? 0 : -1);
        searchCache.current[key] = results;
      } catch (_e) {
        // ignore abort/errors for suggestions
      } finally {
        setIsSearching(false);
      }
    };
    const t = setTimeout(doSearch, SEARCH_DEBOUNCE_MS);
    return () => {
      controller.abort();
      clearTimeout(t);
    };
  }, [ticker]);

  const currency = tickerData ? currencyForTicker(tickerData.ticker) : null;

  const formatPercentage = (value: number) => {
    return `${value >= 0 ? '+' : '−'}${Math.abs(value).toFixed(2)}%`;
  };

  const formatNumber = (value: number) => {
    return value.toFixed(4);
  };

  const sparklineData = tickerData
    ? tickerData.prices.map((price, i) => ({ date: tickerData.dates[i], price }))
    : [];

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <header>
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight text-foreground">
          <Search className="h-5 w-5 text-muted-foreground" />
          Ticker Information Lookup
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Get comprehensive information about any stock ticker including prices, metrics, and company details
        </p>
      </header>

      <Card className="shadow-card">
        <CardContent className="pt-6">
          <form onSubmit={handleSubmit} className="flex gap-2">
            <div className="relative flex-1">
              <Input
                type="text"
                placeholder="Enter ticker or company (e.g., AAPL or Apple)"
                value={ticker}
                onChange={(e) => {
                  setTicker(e.target.value);
                  setIsSuggestionsOpen(true);
                }}
                className="w-full"
                disabled={loading}
                aria-label="Ticker or company name"
                aria-autocomplete="list"
                aria-expanded={isSuggestionsOpen && searchResults.length > 0}
              />
              {/* Keyboard navigation for suggestions */}
              <div className="sr-only" aria-live="polite">
                {isSuggestionsOpen && searchResults.length > 0 ? `${searchResults.length} suggestions available` : ''}
              </div>
              {isSuggestionsOpen && ticker.trim() && searchResults.length > 0 && (
                <div className="absolute left-0 right-0 z-20 mt-1 max-h-64 overflow-y-auto rounded-md border bg-popover p-1 shadow-md" role="listbox">
                  {searchResults.map((r, idx) => (
                    <div
                      key={r.ticker}
                      role="option"
                      aria-selected={highlightedIndex === idx}
                      className={`flex cursor-pointer items-center justify-between rounded-sm px-2 py-1.5 ${highlightedIndex === idx ? 'bg-accent' : 'hover:bg-accent/60'}`}
                      onMouseEnter={() => setHighlightedIndex(idx)}
                      onMouseLeave={() => setHighlightedIndex(-1)}
                      onClick={() => {
                        setTicker(r.ticker);
                        setTickerData(null);
                        setIsSuggestionsOpen(false);
                      }}
                    >
                      <div>
                        <div className="text-sm font-medium text-foreground">{r.ticker}</div>
                        <div className="text-xs text-muted-foreground">{r.company_name}</div>
                      </div>
                      {r.sector && <Badge variant="outline" className="font-normal">{r.sector}</Badge>}
                    </div>
                  ))}
                </div>
              )}
            </div>
            <Button type="submit" disabled={loading || !ticker.trim()}>
              {loading ? 'Loading...' : 'Search'}
            </Button>
          </form>
        </CardContent>
      </Card>

      {loading && <LoadingState message="Fetching ticker data..." className="py-8" />}

      {error && <ErrorPanel message={error} />}

      {tickerData && (
        <div className="space-y-6">
          {/* Company Overview */}
          <Card className="shadow-card">
            <CardContent className="space-y-5 pt-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-primary">{tickerData.ticker}</p>
                  <h2 className="text-xl font-semibold text-foreground">{tickerData.company_name}</h2>
                  <div className="mt-2">
                    <ProvenanceBadge kind={tickerData.cached ? 'cached' : 'live'} />
                  </div>
                </div>
                <div className="text-right">
                  <p className="tabular text-3xl font-semibold text-foreground">{formatPrice(tickerData.current_price, currency)}</p>
                  <div className={`flex items-center justify-end gap-1.5 ${tickerData.price_change >= 0 ? 'text-gain' : 'text-loss'}`}>
                    {tickerData.price_change >= 0 ? (
                      <TrendingUp className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <TrendingDown className="h-4 w-4" aria-hidden="true" />
                    )}
                    <span className="tabular font-semibold">{formatPercentage(tickerData.price_change_pct)}</span>
                  </div>
                </div>
              </div>

              <dl className="grid grid-cols-2 gap-4 border-t pt-4 md:grid-cols-4">
                {[
                  ['Sector', tickerData.sector],
                  ['Industry', tickerData.industry],
                  ['Country', tickerData.country],
                  ['Exchange', tickerData.exchange],
                ].map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
                    <dd className="text-sm font-medium text-foreground">{value}</dd>
                  </div>
                ))}
              </dl>
            </CardContent>
          </Card>

          {/* Price Information */}
          <section>
            <SectionHeader
              icon={<TrendingUp />}
              title="Price Information"
              description={
                currency
                  ? `Prices in ${currency} (the listing's trading currency; no conversion applied)`
                  : 'Prices in the listing’s local trading currency (no conversion applied)'
              }
            />
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
              <StatCard label="Current Price" value={formatPrice(tickerData.current_price, currency)} />
              <StatCard
                label="Price Change"
                value={formatPrice(tickerData.price_change, currency, { signed: true })}
                tone={tickerData.price_change >= 0 ? 'gain' : 'loss'}
              />
              <StatCard label="Data Points" value={tickerData.data_points} />
              <StatCard label="Last Updated" value={<span className="text-lg">{tickerData.last_updated}</span>} />
            </div>
          </section>

          {/* Risk Metrics */}
          {tickerData.risk && (
            <section>
              <SectionHeader icon={<Info />} title="Risk Metrics" />
              <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                {tickerData.annualized_return !== undefined && (
                  <StatCard
                    label="Annualized Return"
                    value={formatPercentage(tickerData.annualized_return * 100)}
                    tone={tickerData.annualized_return >= 0 ? 'gain' : 'loss'}
                  />
                )}
                {tickerData.risk !== undefined && (
                  <StatCard label="Risk (Volatility)" value={`${(tickerData.risk * 100).toFixed(2)}%`} />
                )}
                {tickerData.sharpe_ratio !== undefined && (
                  <StatCard label="Sharpe Ratio" value={formatNumber(tickerData.sharpe_ratio)} />
                )}
                {tickerData.max_drawdown !== undefined && (
                  <StatCard
                    label="Max Drawdown"
                    value={formatPercentage(tickerData.max_drawdown * 100)}
                    tone={tickerData.max_drawdown < 0 ? 'loss' : 'default'}
                  />
                )}
              </div>
            </section>
          )}

          {/* Price Chart Data */}
          <Card className="shadow-card">
            <CardHeader>
              <CardTitle className="text-base">Recent Price Data</CardTitle>
              <p className="text-sm text-muted-foreground">
                Historical price data for analysis and visualization
              </p>
            </CardHeader>
            <CardContent className="space-y-4">
              {sparklineData.length > 1 && (
                <div className="h-32" role="img" aria-label={`Price history for ${tickerData.ticker}`}>
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={sparklineData} margin={{ top: 4, right: 4, bottom: 0, left: 4 }}>
                      <defs>
                        <linearGradient id="tickerSpark" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor={chartTheme.portfolioPalette[2]} stopOpacity={0.25} />
                          <stop offset="100%" stopColor={chartTheme.portfolioPalette[2]} stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <XAxis dataKey="date" hide />
                      <YAxis domain={['auto', 'auto']} hide />
                      <RechartsTooltip
                        formatter={(value: number) => [formatPrice(value, currency), 'Price']}
                        labelStyle={{ color: chartTheme.text.secondary }}
                        contentStyle={{ borderRadius: 8, borderColor: chartTheme.border, fontSize: 12 }}
                      />
                      <Area
                        type="monotone"
                        dataKey="price"
                        stroke={chartTheme.portfolioPalette[2]}
                        strokeWidth={1.5}
                        fill="url(#tickerSpark)"
                        isAnimationActive={false}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
              <div className="text-sm text-muted-foreground">
                <p>Available price points: <span className="tabular">{tickerData.prices.length}</span></p>
                <p>Date range: {tickerData.dates[0]} to {tickerData.dates[tickerData.dates.length - 1]}</p>
                <p className="mt-2">
                  <strong className="text-foreground">Note:</strong> This data can be used to create charts, calculate additional metrics,
                  or perform portfolio analysis.
                </p>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
};
