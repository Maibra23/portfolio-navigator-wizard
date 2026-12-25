# Data Sources and Methodology

This document is the single source of truth for data provenance, processing pipeline, financial methodology, and assumptions in the Portfolio Navigator Wizard project. It supports transparency, reproducibility, and correct interpretation of results.

---

## Table of Contents

1. [External Data Sources](#1-external-data-sources)
2. [Ticker Universe](#2-ticker-universe)
3. [Data Processing Pipeline](#3-data-processing-pipeline)
4. [Financial Methodology](#4-financial-methodology)
5. [Data Freshness and Update Schedule](#5-data-freshness-and-update-schedule)
6. [Assumptions and Limitations](#6-assumptions-and-limitations)
7. [Data Attribution Policy](#7-data-attribution-policy)
8. [Data Workflow Architecture](#8-data-workflow-architecture)

---

## 1. External Data Sources

### 1.1 Market Price Data

| Attribute | Value |
|-----------|--------|
| **Provider** | Yahoo Finance |
| **Libraries** | yfinance 0.2.66, yahooquery >= 2.4.1 |
| **Base URL** | https://query1.finance.yahoo.com |
| **Data** | Monthly close prices, adjusted for share splits but not for dividends |
| **History** | Up to 20 years (required for stress tests including 2008 crisis) |
| **Authentication** | None (public, unauthenticated API) |
| **Rate limits** | ~2,000 requests/day; batch size 20; 1.3–4 seconds delay between requests |
| **Code location** | `backend/utils/enhanced_data_fetcher.py` (`_fetch_ticker_yahooquery`, `_fetch_ticker_yahooquery_range`) |

### 1.2 Fundamental and Metadata

| Attribute | Value |
|-----------|--------|
| **Provider** | Yahoo Finance (yahooquery) |
| **Data** | Sector, industry, country, exchange, company name/summary |
| **Code location** | `backend/utils/enhanced_data_fetcher.py` |

### 1.3 Foreign Exchange Rates

| Attribute | Value |
|-----------|--------|
| **Provider** | Yahoo Finance (yahooquery) |
| **Ticker format** | XXXUSD=X (e.g. SEKUSD=X, EURUSD=X) |
| **Supported pairs** | EUR, GBP, SEK, CHF, NOK, DKK, PLN vs USD |
| **Purpose** | Convert non-USD-denominated ticker prices to USD for consistent analysis |
| **Granularity** | Daily; missing dates (weekends/holidays) forward-filled |
| **Code location** | `backend/utils/fx_fetcher.py` |

### 1.4 Ticker Universe Sources

| Source | Description | When used |
|--------|-------------|-----------|
| **Validated master list (CSV)** | `backend/scripts/reports/fetchable_master_list_validated_latest.csv`; ~1,432 validated tickers | Loaded when Redis `master_ticker_list_validated` is empty |
| **Redis master list** | Keys `master_ticker_list`, `master_ticker_list_validated` | Primary; validated list has 1-year TTL |
| **Wikipedia** | S&P 500: List_of_S%26P_500_companies; NASDAQ 100: Nasdaq-100 (tables scraped via pandas `read_html`) | Bootstrap when master list is empty |
| **Hardcoded ETF list** | 15 major ETFs: SPY, IVV, VOO, QQQ, VTI, EFA, IWM, GLD, VEA, DIA, VWO, BND, AGG, VXUS, VTV | Always included in universe; defined in `_fetch_top_etfs()` in `enhanced_data_fetcher.py` |

---

## 2. Ticker Universe

- **Universe size**: ~1,432 validated tickers (S&P 500, NASDAQ 100, 15 major ETFs). Exact count depends on validation run.
- **Validation**: A ticker is “validated” only if it has both prices and sector data successfully fetched and cached. The validated list is published to Redis and CSV after a full fetch run.
- **Feature flag**: `USE_VALIDATED_MASTER_LIST` (default false) restricts the fetcher to the validated list only; when false, the full master list with inference path is used.

---

## 3. Data Processing Pipeline

### 3.1 Ingestion

- **Flow**: Master ticker list (Redis or CSV or Wikipedia bootstrap) → `EnhancedDataFetcher.fetch_ticker_data()`.
- **Request handling**: Single worker (`MAX_WORKERS = 1`), batch size 20, random delay 1.3–4 seconds between batches to respect rate limits.
- **Data fetched**: 20 years of monthly closing prices from Yahoo Finance; sector/metadata from Yahoo. A month that is not over is left out. Each refresh fetches the whole history again, so currencies and share splits are never mixed.
- **Dividends**: Not included in any return. Shares that pay dividends gave more than the app shows. The app and the reports say so.

### 3.2 Validation Rules

Applied in `enhanced_data_fetcher.py` (`_validate_price_data` and `_validate_and_cache_price_data`):

| Rule | Threshold | Action if failed |
|------|-----------|------------------|
| Minimum data points | At least 12 months | Ticker rejected, not cached |
| Missing values | No more than 20% missing | Ticker rejected |
| Price range | All prices between 0.01 and 10,000 | Ticker rejected (suspicious range) |
| All-zero / negative | No all-zero or negative price series | Ticker rejected |
| Non-zero variance | Required for metrics | Implicit in downstream computation |

### 3.3 FX Conversion

- **When**: Non-USD tickers are converted to USD at storage time (in `enhanced_data_fetcher.py`) using `FXRateFetcher`.
- **Method**: Historical daily FX rates from Yahoo; each monthly price is multiplied by the last rate of the same month. Months before the first rate are left out. Without rates the share is not stored, because prices in mixed currencies give wrong returns.
- **Why the last rate**: The price is the last one of the month, although Yahoo dates it on the first.
- **What it means**: All returns and risks in the app are measured in US dollars, while amounts are shown in kronor. The movement of the krona against the dollar is not included. The app and the reports say so.
- **Metadata**: Stored in `ticker_data:meta:{TICKER}`: `native_currency`, `stored_currency`, `converted`.

### 3.4 Metric Computation

- **Location**: `port_analytics.py` (primary for API/UI), `batch_compute_all_metrics.py` / `calculate_portfolio_ticker_metrics.py` for batch backfill.
- **Input**: Monthly close prices (after validation and FX conversion).
- **Outputs**: Average yearly return, compound yearly return, risk (volatility), max drawdown, Sharpe ratio, skewness, kurtosis, data quality flag. See [Section 4](#4-financial-methodology) for formulas.
- **Storage**: Computed at fetch time; stored in Redis `ticker_data:metrics:{TICKER}` with same TTL as prices.

### 3.5 Storage

- **Backend**: Redis via `RedisFirstDataService` and `redis_portfolio_manager`.
- **Key patterns**: See `docs/DATA_DICTIONARY.md` and `docs/REDIS_ARCHITECTURE.md`.
- **Ticker data**: Prices stored as gzip-compressed JSON. TTLs use +/- 15% jitter to avoid stampede on expiry.

---

## 4. Financial Methodology

### 4.1 Returns

The formulas are in `backend/utils/return_metrics.py`. The app uses two different yearly returns:

| Name | Formula | Used for |
|------|---------|----------|
| **Compound yearly return** | `product(1 + monthly returns) ^ (12 / months) - 1` | The main return shown, and all tax examples |
| **Average yearly return** | `(1 + average monthly return) ^ 12 - 1` | Optimization, Sharpe ratio and Monte Carlo |

The compound return is what the money really did. The average return is never lower, and it can be positive
although money was lost. Example: plus 50 % and then minus 40 % averages to plus 5 %, but 100 SEK has become 90 SEK.

Portfolio figures use the months that all holdings share. At least 12 months are needed. When prices are
missing, the answer is an error that names the holdings. There are no default values and no upper limits.
A return above 50 % or a Sharpe ratio above 2.5 is shown as it is, with a warning.

### 4.2 Risk (Volatility)

- **Annualized volatility**: `annual_risk = monthly_std * sqrt(12)`.

### 4.3 Maximum Drawdown

- **Computation**:  
  - Cumulative growth: `cumulative = (1 + returns).cumprod()`  
  - Running maximum: `rolling_max = cumulative.expanding().max()`  
  - Drawdowns: `drawdowns = (cumulative - rolling_max) / rolling_max`  
  - **Max drawdown**: `drawdowns.min()`.

### 4.4 Sharpe Ratio

- **Formula**: `(portfolio_return - risk_free_rate) / portfolio_risk`  
- `portfolio_return` is the average yearly return. The ratio is missing when the risk is zero.
- **Risk-free rate**: 0.038 (3.8%), a fixed assumption. See also [Section 6](#6-assumptions-and-limitations). The figure stored per share in Redis (`enhanced_data_fetcher.py`) uses 0 and is not shown in the app.

### 4.5 Correlation and Two-Asset Risk

- **Correlation**: Pearson correlation of aligned monthly returns.
- **Two-asset portfolio risk**:  
  `portfolio_risk = sqrt(w1^2*σ1^2 + w2^2*σ2^2 + 2*w1*w2*σ1*σ2*ρ)`.

### 4.6 Diversification Score

- Multiple implementations exist in the codebase: correlation-based (`_calculate_portfolio_diversification_score`: max(0, 100 - avg_correlation*100)), sector/allocation-based (`_calculate_sophisticated_diversification_score`), simple count-based (`_calculate_simple_diversification_score`), and the portfolio router variant combining correlation and concentration: `(1 - avg_correlation) * (1 - concentration) * len(stocks) / 10`.  
- The portfolio router and strategy optimizer use `port_analytics` variants (sophisticated or correlation-based). See `port_analytics.py` and `routers/portfolio.py` for the exact variant per endpoint.

### 4.7 Data Quality Flag

- **Definition**: `data_quality = 'good'` if at least 180 months of returns (~15 years); otherwise `'limited'`.

### 4.8 Portfolio Optimization

- **MVO (Mean-Variance Optimization)**: PyPortfolioOpt (`EfficientFrontier`); objectives include max Sharpe, min variance, target return/risk.
- **Dynamic weighting**: scipy SLSQP in `EnhancedPortfolioGenerator` for risk-profile-based portfolio generation.
- **Min overlap**: Default 12 months of overlapping returns for optimization; configurable in code.

### 4.9 Stress Testing

- **Scenarios**: Historical windows (e.g. COVID-19 Feb–Apr 2020; 2008 crisis Sep 2008–Mar 2010).
- **Portfolio value**: The monthly growth of each share times its weight, starting at 100. The price of one
  share does not matter. A share without prices in the period is left out and named, together with the part
  of the portfolio that the figures cover.
- **Metrics**: Total return and volatility for the crisis months. The largest fall that ends in the crisis, from the highest
  earlier value. Recovery is the first month back at that value. The rise needed is `peak / last value - 1`.
  When a crisis has no prices at all, its figures are missing and it is not part of the resilience score.
- **Resilience score**: The app's own index, not an established measure. See `_calculate_resilience_score`.

### 4.10 Quality Score

The app's own index from 0 to 100 (`calculate_quality_score`), from the real monthly returns of the portfolio:
risk profile match 40 %, Sortino ratio 30 % (2 or more gives full points), diversification 20 % and
consistency 10 %.

- **Sortino ratio**: `(average yearly return - 3.8 %) / downside risk`. Downside risk is the root of the mean of
  `min(monthly return - 3.8 % / 12, 0)^2` over all months, times the root of 12.
- **Consistency**: `100 * exp(-risk / average yearly return)`, and 0 when the average return is not positive.

### 4.11 Monte Carlo Simulation

- **Model**: geometric Brownian motion. The yearly growth rate is `ln(1 + r)`, where r is the **average** yearly return.
  One month: `value * exp((ln(1 + r) - risk^2 / 2) / 12 + risk * sqrt(1 / 12) * Z)`.
- **Check**: the average of all outcomes after n years is `value * (1 + r)^n`, the same as ordinary compounding.
  The median is lower, because losses weigh more than gains.
- **Why not the compound return**: it is already reduced by the ups and downs, so they would count twice.
- **Five year projection**: 5 000 paths. Buying costs are deducted at the start. Rebalancing costs and, for ISK and KF,
  the standard tax are deducted from every path at the end of each year. AF values are shown as if everything is sold
  at that date.
- **Shock scenarios**: replace the average return and the risk during the months of the shock. The other months are the same.
- **Hypothetical scenarios**: the stated loss for the period is turned into a yearly rate, so the simulated average
  ends at the stated loss. The sector falls are assumptions, not measured figures.
- **Errors**: an impossible figure (for example a return of minus 100 % or a missing risk) gives an error. There are no substitute results.

### 4.12 Tax and Transaction Costs

- **Tax**: Swedish rules for ISK, KF and AF. All rates are in `backend/config/swedish_tax_rates.json` with source and check
  date. After the last confirmed year the projection uses the latest confirmed rates and says so.
- **Return used**: tax examples and the comparison between accounts use the compound yearly return.
- **Transaction costs**: Avanza courtage classes and quarterly rebalancing of 10 % of each position, in `transaction_cost_calculator.py`.

---

## 5. Data Freshness and Update Schedule

| Data | TTL | Refresh mechanism |
|------|-----|--------------------|
| Ticker prices, sector, metrics, meta | 28 days (±15% jitter) | On cache miss; background TTL monitor and refresh scripts |
| FX rates | 24 hours | On access; cached in Redis |
| Master ticker list | 24 hours (full); 1 year (validated) | Reload from Redis/CSV/Wikipedia as above |
| Portfolio buckets | 7 days | Background regen (e.g. every 30 min check); `scheduled_regen.py` (weekly) |
| Strategy portfolios | 2 days (documented in plan); 7 days in code | Pre-generation at startup; background regen |
| Eligible tickers (optimization) | 7 days | Invalidated on new ticker cache; background regen |
| portfolio:top_pick, portfolio:stats | 7 / 14 days | Set by `scheduled_regen.py` |

- **Background tasks** (in `main.py`): TTL monitoring every 6 hours; cache regeneration supervisor every 30 minutes; Redis health watchdog every 60 seconds.
- **Yahoo Finance unavailability**: No automatic fallback provider; cached data in Redis remains available until TTL expiry. Staleness and availability are limited by cache TTL and regeneration.

---

## 6. Assumptions and Limitations

- **Risk-free rate**: Standardized at 3.8% (0.038) across port_analytics, MVO optimizer, portfolio router, and strategy optimizer for Sharpe ratio calculations.
- **Two returns**: The compound yearly return describes the past, and the average yearly return is used in models. See Section 4.1. Historical performance does not predict future results.
- **FX**: Conversion uses historical spot-style rates from Yahoo, not transaction rates; suitable for analysis, not execution.
- **Data quality**: Yahoo Finance data may contain gaps or inaccuracies; validation rules (Section 3.2) reduce but do not eliminate bad data.
- **Rate limits**: Yahoo Finance is subject to rate limits and may throttle or fail; the system is designed to minimize calls via Redis-first caching.

---

## 7. Data Attribution Policy

- **Primary source**: Yahoo Finance (market data and FX).
- **UI**: Data source should be credited wherever portfolio recommendations, optimization results, stress tests, projections, or exports are shown (e.g. “Data source: Yahoo Finance” or “Source: Yahoo Finance (monthly returns, annualized). Historical data for educational purposes only.”).
- **Full methodology**: This document and `docs/DATA_DICTIONARY.md` are the reference for detailed attribution and methodology.

---

## 8. Data Workflow Architecture

```mermaid
flowchart TD
    subgraph sources ["External Data Sources"]
        YF["Yahoo Finance\n(yfinance/yahooquery)\nMonthly Adj Close, 20yr"]
        YFFX["Yahoo Finance FX\n(SEKUSD=X, EURUSD=X, etc.)"]
        Wiki["Wikipedia\n(S&P 500 / NASDAQ 100\nconstituent lists)"]
        CSV["CSV Master List\n(~1,432 validated tickers)"]
        ETF["Hardcoded ETF List\n(15 major ETFs)"]
    end

    subgraph ingestion ["Ingestion Layer"]
        ML["Master Ticker List\n(Redis: master_ticker_list)"]
        Fetch["EnhancedDataFetcher\nBatch 20, 1.3-4s delay\n~2000 req/day"]
        FXFetch["FXRateFetcher\n7 currency pairs"]
    end

    subgraph processing ["Processing Layer"]
        Validate["Data Validation\nmin 12 points\nmissing less than 20%\nprice range 0.01-10000"]
        FXConvert["FX Normalization\nNon-USD to USD\nForward-fill gaps"]
        Metrics["Metric Computation\nAnn. Return, Volatility\nSharpe, Max Drawdown\nSkewness, Kurtosis"]
    end

    subgraph storage ["Storage Layer (Redis)"]
        Prices["ticker_data:prices:TICKER\nGzip JSON, TTL 28d"]
        Sectors["ticker_data:sector:TICKER\nTTL 28d"]
        MetricsCache["ticker_data:metrics:TICKER\nTTL 28d"]
        MetaCache["ticker_data:meta:TICKER\nCurrency info, TTL 28d"]
        FXCache["fx_rates:CURRENCY:USD\nTTL 24h"]
    end

    subgraph generation ["Portfolio Generation"]
        PortGen["EnhancedPortfolioGenerator\nDynamicWeightingSystem\n(scipy SLSQP)"]
        MVO["MVO Optimizer\nPyPortfolioOpt\nEfficient Frontier"]
        Strategy["Strategy Portfolios\n18 pure + 90 personalized"]
        StressTest["StressTestAnalyzer\n2008, COVID scenarios\nVaR, CVaR, Recovery"]
        Tax["SwedishTaxCalculator\nISK/KF/AF rules"]
    end

    subgraph output ["Output Layer"]
        Buckets["portfolio_bucket:profile:n\nTTL 3-7d"]
        StratCache["strategy_portfolios:*\nTTL 2d"]
        API["FastAPI Endpoints\n/api/v1/portfolio/*"]
        Frontend["React Frontend\nRecharts Visualizations"]
    end

    subgraph background ["Background Jobs"]
        TTLMon["TTL Monitor\nEvery 6 hours"]
        RegenSup["Cache Regen Supervisor\nEvery 30 minutes"]
        HealthWD["Redis Health Watchdog\nEvery 60 seconds"]
        SchedRegen["Scheduled Regeneration\nWeekly cron"]
    end

    Wiki --> ML
    CSV --> ML
    ETF --> ML
    ML --> Fetch
    YF --> Fetch
    YFFX --> FXFetch

    Fetch --> Validate
    Validate --> FXConvert
    FXFetch --> FXConvert
    FXConvert --> Metrics

    Metrics --> Prices
    Metrics --> MetricsCache
    Fetch --> Sectors
    FXConvert --> MetaCache
    FXFetch --> FXCache

    Prices --> PortGen
    Prices --> MVO
    Prices --> StressTest
    MetricsCache --> PortGen
    MetricsCache --> MVO

    PortGen --> Buckets
    Strategy --> StratCache
    Buckets --> API
    StratCache --> API
    MVO --> API
    StressTest --> API
    Tax --> API
    API --> Frontend

    TTLMon --> Prices
    RegenSup --> Buckets
    RegenSup --> StratCache
    SchedRegen --> Buckets
    HealthWD --> storage
```

---

For Redis key-level detail, see [DATA_DICTIONARY.md](DATA_DICTIONARY.md). For Redis architecture and workflows, see [REDIS_ARCHITECTURE.md](REDIS_ARCHITECTURE.md).
