/* eslint-disable @typescript-eslint/no-explicit-any */
import { formatPct, formatRatio, formatSEK } from "@/lib/format";
import {
  isFigure,
  type PortfolioFigures,
  type SelectedPortfolioData,
} from "@/lib/portfolioMetrics";
import { usePortfolioMetrics } from "@/hooks/usePortfolioMetrics";
import { ErrorWithRetry } from "@/components/app/ErrorWithRetry";
import { YearlyReturn } from "@/components/app/YearlyReturn";
import {
  MonteCarloCard,
  PerformanceSummaryCard,
  QualityScoreCard,
  type TripleOptimizationResponse as SharedOptimizationResponse,
} from "./FinalAnalysisComponents";
import { PortfolioComparisonTable } from "./PortfolioComparisonTable";
import React, {
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
} from "react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StepCardHeader } from "@/components/wizard/StepCardHeader";
import { StepHeaderIcon } from "@/components/wizard/StepHeaderIcon";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  ScatterChart,
  Scatter,
  XAxis,
  YAxis,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  Legend,
  ReferenceArea,
  ReferenceDot,
  Line,
  ComposedChart,
  Label,
  Area,
} from "recharts";
import type { TooltipProps } from "recharts";
import type { ValueType, NameType } from "recharts/types/component/DefaultTooltipContent";
import { API_ENDPOINTS } from "@/config/api";
import { LandscapeHint } from "@/components/ui/landscape-hint";
import { StickyNav } from "@/components/ui/sticky-nav";
import { portfolio as portfolioIdentity, categorical } from "@/lib/seriesColors";
import { ChartPanel } from "@/components/app/ChartPanel";
import { ChartLegend } from "@/components/app/ChartLegend";
import { DataTable } from "@/components/app/DataTable";
import { maxRiskFor } from "@/lib/riskLimits";
import { DataSourceAttribution } from "./DataSourceAttribution";
import { FinanceTooltip } from "@/components/ui/finance-tooltip";
import {
  ArrowLeft,
  Shield,
  BarChart3,
  Target,
  Zap,
  Info,
  CheckCircle,
  AlertTriangle,
  Lightbulb,
  LineChart,
  RotateCcw,
  Loader2,
  RefreshCw,
  ZoomOut,
  ZoomIn,
  BookOpen,
  ChevronDown,
} from "lucide-react";
import { useTheme } from "@/hooks/useTheme";
import { getChartTheme, getPortfolioColors, getVisualizationPalette } from "@/utils/chartThemes";
import { getRechartsTooltipProps } from "@/utils/rechartsTooltipConfig";
import { Skeleton } from "@/components/ui/skeleton";
import { colors } from "@/utils/semanticColors";

// Layout constants (theme-independent)
const layoutConstants = {
  spacing: {
    cardPadding: "16px",
    sectionGap: "16px",
  },
  radius: "18px",
  legend: {
    fontSize: 12,
  },
};

const formatPercent = (value: number | null | undefined) =>
  formatPct(value, { decimals: 2 });

interface PortfolioOptimizationProps {
  onNext: () => void;
  onPrev: () => void;
  selectedStocks: PortfolioAllocation[];
  riskProfile: string;
  capital: number;
  onPortfolioSelection?: (portfolio: SelectedPortfolioData) => void;
  initialSelectedPortfolio?: SelectedPortfolioData | null;
}

interface PortfolioAllocation {
  symbol: string;
  allocation: number;
  name?: string;
  assetType?: "stock" | "bond" | "etf";
}

interface EfficientFrontierPoint {
  risk: number;
  return: number;
  weights: number[];
  type:
    | "current"
    | "optimized"
    | "frontier"
    | "random"
    | "inefficient_frontier"
    | "weights_optimized"
    | "market_optimized";
  sharpe_ratio?: number;
}

interface EligibleTicker {
  ticker: string;
  expected_return: number;
  volatility: number;
  sector?: string;
  company_name?: string;
}

interface NormalizedPoint {
  x: number;
  y: number;
}

interface SelectionBox {
  start?: NormalizedPoint & { isPixel?: boolean; isPlotAreaRelative?: boolean };
  end?: NormalizedPoint & { isPixel?: boolean; isPlotAreaRelative?: boolean };
}

// Helper interface for data coordinates
interface DataCoordinates {
  x: number;
  y: number;
}

const clampValue = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);
const clampNormalized = (value: number) => clampValue(value, 0, 1);
const normalizedToDomain = (normalized: number, domain: [number, number]) =>
  domain[0] + normalized * (domain[1] - domain[0]);
const normalizedToDomainY = (normalized: number, domain: [number, number]) =>
  domain[1] - normalized * (domain[1] - domain[0]);

interface MVOOptimizationResponse {
  optimization_type: string;
  strategy_name: string;
  optimized_portfolio: {
    tickers: string[];
    weights: Record<string, number>;
    weights_list: number[];
    metrics: PortfolioFigures;
    /** How the shares were chosen, so the page can say it. */
    selectionBasis?: string;
    /** True when the figures describe months already gone, not a forecast. */
    figuresAreHistorical?: boolean;
    /** Plain wording for the page, written by the backend. */
    caution?: string;
  };
  current_portfolio?: {
    weights: Record<string, number>;
    metrics: PortfolioFigures;
  };
  efficient_frontier: EfficientFrontierPoint[];
  inefficient_frontier?: EfficientFrontierPoint[]; // Lower part of hyperbola
  random_portfolios: EfficientFrontierPoint[];
  capital_market_line?: EfficientFrontierPoint[]; // CML points
  improvements?: {
    return_improvement: number;
    risk_improvement: number;
    sharpe_improvement: number;
  };
  metadata: {
    num_tickers: number;
    processing_time_seconds: number;
    risk_free_rate: number;
  };
}

interface TripleOptimizationResponse {
  current_portfolio: { tickers: string[]; weights: Record<string, number>; metrics: PortfolioFigures };
  weights_optimized_portfolio: MVOOptimizationResponse;
  market_optimized_portfolio: MVOOptimizationResponse | null;
  comparison: SharedOptimizationResponse["comparison"];
  optimization_metadata: SharedOptimizationResponse["optimization_metadata"] & {
    /** What the suggestion rests on, named by the backend. */
    recommendationBasis?: string;
    /** Set when the suggested portfolio was chosen on its own past figures. */
    recommendationCaution?: string | null;
    /** Whether the three were ranked over the months they all share. */
    comparedOverSharedMonths?: boolean;
    sharedMonths?: number | null;
  };
}

// Helper function to get risk profile display name
const getRiskProfileDisplay = (profile?: string): string => {
  const profileMap: Record<string, string> = {
    "very-conservative": "Very Conservative",
    conservative: "Conservative",
    moderate: "Moderate",
    aggressive: "Aggressive",
    "very-aggressive": "Very Aggressive",
  };
  return profileMap[profile || ""] || "Moderate";
};

export const PortfolioOptimization = ({
  onNext,
  onPrev,
  selectedStocks,
  riskProfile,
  capital,
  onPortfolioSelection,
  initialSelectedPortfolio,
}: PortfolioOptimizationProps) => {
  // Get current theme for dynamic colors
  const { theme } = useTheme();
  const chartTheme = getChartTheme(theme);
  const portfolioColors = getPortfolioColors(theme);
  const vividPalette = getVisualizationPalette(theme);

  const [activeTab, setActiveTab] = useState<
    "overview" | "optimization" | "analysis" | "recommendations"
  >(initialSelectedPortfolio ? "analysis" : "optimization");
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingEligibleTickers, setIsLoadingEligibleTickers] =
    useState(false);
  const [efficientFrontier, setEfficientFrontier] = useState<
    EfficientFrontierPoint[]
  >([]);
  const [inefficientFrontier, setInefficientFrontier] = useState<
    EfficientFrontierPoint[]
  >([]);
  const [randomPortfolios, setRandomPortfolios] = useState<
    EfficientFrontierPoint[]
  >([]);
  const [mvoResults, setMvoResults] = useState<MVOOptimizationResponse | null>(
    null,
  );
  const [tripleOptimizationResults, setTripleOptimizationResults] =
    useState<TripleOptimizationResponse | null>(null);
  const [selectedPortfolio, setSelectedPortfolio] = useState<
    "current" | "weights" | "market"
  >("current");
  const [eligibleTickers, setEligibleTickers] = useState<EligibleTicker[]>([]);
  /** Tickers for Stock Universe chart only (relaxed criteria, almost all). Optimization uses eligibleTickers. */
  const [stockUniverseTickers, setStockUniverseTickers] = useState<EligibleTicker[]>([]);
  const [currentPortfolio, setCurrentPortfolio] = useState<
    PortfolioAllocation[]
  >(Array.isArray(selectedStocks) ? selectedStocks : []);
  const [optimizedPortfolio, setOptimizedPortfolio] = useState<
    PortfolioAllocation[]
  >([]);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [portfolioTickersMetrics, setPortfolioTickersMetrics] = useState<
    Map<
      string,
      {
        volatility: number;
        expected_return: number;
        company_name?: string;
        sector?: string;
      }
    >
  >(new Map());

  // Box zoom state for eligible tickers chart
  const [eligibleTickersSelectionBox, setEligibleTickersSelectionBox] =
    useState<SelectionBox | null>(null);
  const [eligibleTickersSelectionBoxData, setEligibleTickersSelectionBoxData] =
    useState<{ start: DataCoordinates; end: DataCoordinates } | null>(null);
  const [eligibleTickersZoomHistory, setEligibleTickersZoomHistory] = useState<
    Array<{ x: [number, number]; y: [number, number] }>
  >([]);
  const [eligibleTickersCurrentDomain, setEligibleTickersCurrentDomain] =
    useState<{ x: [number, number]; y: [number, number] } | null>(null);
  const [isEligibleTickersSelecting, setIsEligibleTickersSelecting] =
    useState(false);

  // Box zoom state for efficient frontier chart
  const [efficientFrontierSelectionBox, setEfficientFrontierSelectionBox] =
    useState<SelectionBox | null>(null);
  const [
    efficientFrontierSelectionBoxData,
    setEfficientFrontierSelectionBoxData,
  ] = useState<{ start: DataCoordinates; end: DataCoordinates } | null>(null);
  const [efficientFrontierZoomHistory, setEfficientFrontierZoomHistory] =
    useState<Array<{ x: [number, number]; y: [number, number] }>>([]);
  const [efficientFrontierCurrentDomain, setEfficientFrontierCurrentDomain] =
    useState<{ x: [number, number]; y: [number, number] } | null>(null);
  const [isEfficientFrontierSelecting, setIsEfficientFrontierSelecting] =
    useState(false);

  // Zoom level: 1 = default (tight fit), < 1 = zoom out (wider), > 1 = zoom in (tighter)
  const [eligibleTickersZoomLevel, setEligibleTickersZoomLevel] =
    useState<number>(1);
  const [eligibleTickersOriginalDomain, setEligibleTickersOriginalDomain] =
    useState<{ x: [number, number]; y: [number, number] } | null>(null);
  const [efficientFrontierZoomLevel, setEfficientFrontierZoomLevel] =
    useState<number>(1);
  const [efficientFrontierOriginalDomain, setEfficientFrontierOriginalDomain] =
    useState<{ y: [number, number] } | null>(null);

  // "Understanding this chart" collapsed by default; user can expand to read
  const [understandingChartOpen, setUnderstandingChartOpen] = useState(false);
  const handleUnderstandingChartOpenChange = useCallback((open: boolean) => {
    setUnderstandingChartOpen(open);
  }, []);

  // Visibility toggles for efficient frontier chart series
  const [visibleSeries, setVisibleSeries] = useState({
    randomPortfolios: true,
    efficientFrontier: true,
    inefficientFrontier: true,
    cml: true,
    currentPortfolio: true,
    weightsOptimized: true,
    marketOptimized: true,
  });

  // Toggle visibility of a series
  const toggleSeriesVisibility = useCallback(
    (series: keyof typeof visibleSeries) => {
      setVisibleSeries((prev) => ({ ...prev, [series]: !prev[series] }));
    },
    [],
  );

  const {
    metrics: currentMetrics,
    error: metricsError,
    retry: retryMetrics,
  } = usePortfolioMetrics(currentPortfolio, riskProfile);

  // Memoized list of portfolio tickers with their data from eligibleTickers or fetched metrics
  // MUST be declared before eligibleTickersDomain useMemo which uses it
  const portfolioTickersData = useMemo(() => {
    if (
      !currentPortfolio ||
      !Array.isArray(currentPortfolio) ||
      currentPortfolio.length === 0
    ) {
      return [];
    }

    // Find all portfolio tickers in eligibleTickers - use case-insensitive matching
    const portfolioSymbols = new Set(
      currentPortfolio
        .map((s) => s?.symbol?.toUpperCase().trim())
        .filter(Boolean),
    );

    const result: Array<{
      volatility: number;
      expected_return: number;
      ticker: string;
      company_name: string;
      sector?: string;
      isSelected: boolean;
    }> = [];

    // First, try to find in eligibleTickers
    if (
      eligibleTickers &&
      Array.isArray(eligibleTickers) &&
      eligibleTickers.length > 0
    ) {
      const eligibleTickersMap = new Map<string, EligibleTicker>();
      eligibleTickers.forEach((t) => {
        if (t && t.ticker) {
          eligibleTickersMap.set(t.ticker.toUpperCase().trim(), t);
        }
      });

      portfolioSymbols.forEach((symbol) => {
        const tickerData = eligibleTickersMap.get(symbol);
        if (tickerData) {
          // Only add if we have valid metrics (not null/undefined)
          // If metrics are missing, we'll fetch them separately
          const volatility = tickerData.volatility;
          const expected_return = tickerData.expected_return;
          if (
            volatility != null &&
            expected_return != null &&
            typeof volatility === "number" &&
            typeof expected_return === "number" &&
            !isNaN(volatility) &&
            !isNaN(expected_return) &&
            isFinite(volatility) &&
            isFinite(expected_return)
          ) {
            result.push({
              volatility,
              expected_return,
              ticker: tickerData.ticker,
              company_name: tickerData.company_name || tickerData.ticker,
              sector: tickerData.sector,
              isSelected: true,
            });
          }
        }
      });
    }

    // Then, add any missing tickers from fetched metrics
    portfolioSymbols.forEach((symbol) => {
      // Skip if already added from eligibleTickers
      if (result.some((r) => r.ticker.toUpperCase().trim() === symbol)) {
        return;
      }

      const metrics = portfolioTickersMetrics.get(symbol);
      if (metrics) {
        // Find the original ticker format from currentPortfolio to preserve casing
        const originalTicker =
          currentPortfolio.find(
            (s) => s?.symbol?.toUpperCase().trim() === symbol,
          )?.symbol || symbol;
        result.push({
          volatility: metrics.volatility,
          expected_return: metrics.expected_return,
          ticker: originalTicker, // Use original format
          company_name: metrics.company_name || originalTicker,
          sector: metrics.sector,
          isSelected: true,
        });
      }
    });

    // Log for debugging
    if (result.length !== portfolioSymbols.size) {
      const missingSymbols = Array.from(portfolioSymbols).filter(
        (s) => !result.some((r) => r.ticker.toUpperCase().trim() === s),
      );
      console.warn(
        `[PortfolioOptimization] ⚠️ Some portfolio tickers are missing from visualization:`,
        missingSymbols,
      );
      console.log(
        `[PortfolioOptimization] Portfolio symbols:`,
        Array.from(portfolioSymbols),
      );
      console.log(
        `[PortfolioOptimization] Result tickers:`,
        result.map((r) => r.ticker),
      );
    }

    return result;
  }, [currentPortfolio, eligibleTickers, portfolioTickersMetrics]);

  // Portfolio tickers for scatter: no jitter — overlapping points stay stacked and are allowed
  const portfolioTickersDataForScatter = useMemo(() => {
    return portfolioTickersData ?? [];
  }, [portfolioTickersData]);

  // Stock Universe chart scatter: use universe tickers (almost all), not strict eligible
  const eligibleTickersFiltered = useMemo(() => {
    const source = stockUniverseTickers?.length ? stockUniverseTickers : eligibleTickers;
    if (!source || source.length === 0) return [];

    return source
      .filter((t) => {
        if (!t || !t.ticker) return false;
        if (!currentPortfolio || !Array.isArray(currentPortfolio)) return true;
        return !currentPortfolio.some(
          (s) =>
            s &&
            s.symbol &&
            s.symbol.toUpperCase().trim() === t.ticker.toUpperCase().trim(),
        );
      })
      .filter((t) => isFigure(t.volatility) && isFigure(t.expected_return))
      .map((t) => ({
        volatility: t.volatility,
        expected_return: t.expected_return,
        ticker: t.ticker,
        company_name: t.company_name,
        sector: t.sector,
        isSelected: false,
      }));
  }, [stockUniverseTickers, eligibleTickers, currentPortfolio]);

  // Portfolio points for efficient frontier (Current, Weights-Optimized, Market-Optimized) — no jitter, overlapping allowed
  const portfolioPoints = useMemo(() => {
    const points: Array<{
      risk: number;
      return: number;
      type: string;
      sharpe_ratio?: number;
    }> = [];

    // Add Current Portfolio
    if (tripleOptimizationResults?.current_portfolio?.metrics) {
      points.push({
        risk: tripleOptimizationResults.current_portfolio.metrics.risk,
        return:
          tripleOptimizationResults.current_portfolio.metrics.expected_return,
        sharpe_ratio:
          tripleOptimizationResults.current_portfolio.metrics.sharpe_ratio,
        type: "current",
      });
    }

    // Add Weights-Optimized Portfolio
    if (
      tripleOptimizationResults?.weights_optimized_portfolio
        ?.optimized_portfolio?.metrics
    ) {
      points.push({
        risk: tripleOptimizationResults.weights_optimized_portfolio
          .optimized_portfolio.metrics.risk,
        return:
          tripleOptimizationResults.weights_optimized_portfolio
            .optimized_portfolio.metrics.expected_return,
        sharpe_ratio:
          tripleOptimizationResults.weights_optimized_portfolio
            .optimized_portfolio.metrics.sharpe_ratio,
        type: "weights_optimized",
      });
    }

    // Add Market-Optimized Portfolio
    if (
      tripleOptimizationResults?.market_optimized_portfolio?.optimized_portfolio
        ?.metrics
    ) {
      points.push({
        risk: tripleOptimizationResults.market_optimized_portfolio
          .optimized_portfolio.metrics.risk,
        return:
          tripleOptimizationResults.market_optimized_portfolio
            .optimized_portfolio.metrics.expected_return,
        sharpe_ratio:
          tripleOptimizationResults.market_optimized_portfolio
            .optimized_portfolio.metrics.sharpe_ratio,
        type: "market_optimized",
      });
    }

    // Add Legacy Optimized Portfolio (for backward compatibility)
    if (
      !tripleOptimizationResults &&
      mvoResults?.optimized_portfolio?.metrics
    ) {
      points.push({
        risk: mvoResults.optimized_portfolio.metrics.risk,
        return: mvoResults.optimized_portfolio.metrics.expected_return,
        sharpe_ratio: mvoResults.optimized_portfolio.metrics.sharpe_ratio,
        type: "optimized",
      });
    }

    // No jitter — overlapping portfolio points allowed (e.g. current vs optimized at same spot)
    return points;
  }, [tripleOptimizationResults, mvoResults]);

  // Dynamic metrics for Efficient Frontier educational copy (theme-aware collapsible)
  const efficientFrontierExplanationMetrics = useMemo(() => {
    const current = tripleOptimizationResults?.current_portfolio?.metrics;
    const optimal =
      tripleOptimizationResults?.market_optimized_portfolio?.optimized_portfolio
        ?.metrics ??
      tripleOptimizationResults?.weights_optimized_portfolio
        ?.optimized_portfolio?.metrics;
    if (!current || !optimal) return null;
    const percent = (value: number) => (value * 100).toFixed(2);
    return {
      currentReturn: percent(current.expected_return),
      currentRisk: percent(current.risk),
      currentSharpe: formatRatio(current.sharpe_ratio),
      hasOptimal: true,
      optimalReturn: percent(optimal.expected_return),
      optimalRisk: percent(optimal.risk),
      optimalSharpe: formatRatio(optimal.sharpe_ratio),
      riskReductionPct:
        current.risk > 0
          ? (((current.risk - optimal.risk) / current.risk) * 100).toFixed(1)
          : "—",
    };
  }, [tripleOptimizationResults]);

  // Calculate default domain ranges for zoom (percentile-based so chart focuses on main cluster, not outliers)
  const eligibleTickersDomain = useMemo(() => {
    try {
      const volatilities: number[] = [];
      const returns: number[] = [];
      const portfolioVols: number[] = [];
      const portfolioRets: number[] = [];

      const addPortfolio = (vol: number, ret: number) => {
        if (isFinite(vol) && vol >= 0) {
          volatilities.push(vol);
          portfolioVols.push(vol);
        }
        if (isFinite(ret)) {
          returns.push(ret);
          portfolioRets.push(ret);
        }
      };

      const chartTickers = stockUniverseTickers?.length ? stockUniverseTickers : eligibleTickers;
      if (chartTickers && chartTickers.length > 0) {
        chartTickers.forEach((t) => {
          const vol = typeof t?.volatility === "number" ? t.volatility : null;
          const ret =
            typeof t?.expected_return === "number" ? t.expected_return : null;
          if (vol !== null && !isNaN(vol) && isFinite(vol) && vol >= 0) {
            volatilities.push(vol);
          }
          if (ret !== null && !isNaN(ret) && isFinite(ret)) {
            returns.push(ret);
          }
        });
      }

      if (currentMetrics &&
          typeof currentMetrics.risk === "number" &&
          typeof currentMetrics.expectedReturn === "number" &&
          isFinite(currentMetrics.risk) &&
          isFinite(currentMetrics.expectedReturn)) {
        addPortfolio(currentMetrics.risk, currentMetrics.expectedReturn);
      }

      // Portfolio tickers (must be in domain)
      if (portfolioTickersData && portfolioTickersData.length > 0) {
        portfolioTickersData.forEach((t) => {
          const vol = typeof t?.volatility === "number" ? t.volatility : null;
          const ret =
            typeof t?.expected_return === "number" ? t.expected_return : null;
          if (vol != null && ret != null) {
            addPortfolio(vol, ret);
          }
        });
      }

      if (volatilities.length === 0 || returns.length === 0) return null;

      const pct = (arr: number[], p: number) => {
        if (arr.length === 0) return 0;
        const sorted = [...arr].sort((a, b) => a - b);
        const i = (p / 100) * (sorted.length - 1);
        const lo = Math.floor(i);
        const hi = Math.ceil(i);
        if (lo === hi) return sorted[lo];
        return sorted[lo] + (i - lo) * (sorted[hi] - sorted[lo]);
      };

      // Use 5th–95th percentile so chart focuses on main cluster; outliers don't stretch axes
      const volP5 = pct(volatilities, 5);
      const volP95 = pct(volatilities, 95);
      const retP5 = pct(returns, 5);
      const retP95 = pct(returns, 95);

      // Expand to include all portfolio points so they're never clipped
      const minVol = Math.min(volP5, ...portfolioVols);
      const maxVol = Math.max(volP95, ...portfolioVols);
      const minRet = Math.min(retP5, ...portfolioRets);
      const maxRet = Math.max(retP95, ...portfolioRets);

      if (
        !isFinite(minVol) ||
        !isFinite(maxVol) ||
        !isFinite(minRet) ||
        !isFinite(maxRet)
      ) {
        return null;
      }

      const volRange = maxVol - minVol;
      const retRange = maxRet - minRet;
      if (volRange <= 0 || retRange <= 0) return null;

      const padding = 0.12;
      const maxX = Math.max(maxVol * 1.2, maxVol + volRange * 0.1);
      const minY = minRet - retRange * padding;
      const maxY = maxRet + retRange * padding;

      const domain = {
        x: [0, maxX] as [number, number],
        y: [minY, maxY] as [number, number],
      };

      return domain;
    } catch (error) {
      console.error("Error calculating eligibleTickersDomain:", error);
      return null;
    }
  }, [stockUniverseTickers, eligibleTickers, currentMetrics, portfolioTickersData]);

  // Effective Stock Universe domain: apply button zoom (level 1 = base, <1 = zoom out, >1 = zoom in); Y-axis linear to support negative returns
  const effectiveEligibleTickersDomain = useMemo(() => {
    const base = eligibleTickersOriginalDomain || eligibleTickersDomain;
    if (!base?.x?.length || !base?.y?.length || eligibleTickersZoomLevel === 1) {
      return eligibleTickersDomain;
    }
    const [xMin, xMax] = base.x;
    const [yMin, yMax] = base.y;
    const xCenter = (xMin + xMax) / 2;
    const xRange = Math.max(xMax - xMin, 0.01);
    const xEffectiveRange = xRange / eligibleTickersZoomLevel;
    const xDomain: [number, number] = [
      Math.max(0, xCenter - xEffectiveRange / 2),
      xCenter + xEffectiveRange / 2,
    ];
    const yCenter = (yMin + yMax) / 2;
    const yRange = Math.max(yMax - yMin, 0.01);
    const yEffectiveRange = yRange / eligibleTickersZoomLevel;
    const yDomain: [number, number] = [
      yCenter - yEffectiveRange / 2,
      yCenter + yEffectiveRange / 2,
    ];
    return { x: xDomain, y: yDomain };
  }, [eligibleTickersDomain, eligibleTickersOriginalDomain, eligibleTickersZoomLevel]);

  // Check for missing portfolio tickers and show warning (fallback fetch disabled)
  useEffect(() => {
    const checkMissingPortfolioTickers = () => {
      if (
        !currentPortfolio ||
        !Array.isArray(currentPortfolio) ||
        currentPortfolio.length === 0
      ) {
        return;
      }

      // Build a map of eligible tickers with their metrics
      const eligibleTickersMap = new Map<string, EligibleTicker>();
      if (
        eligibleTickers &&
        Array.isArray(eligibleTickers) &&
        eligibleTickers.length > 0
      ) {
        eligibleTickers.forEach((t) => {
          if (t && t.ticker) {
            eligibleTickersMap.set(t.ticker.toUpperCase().trim(), t);
          }
        });
      }

      // Find portfolio tickers that are missing valid metrics:
      // 1. Not in eligibleTickers, OR
      // 2. In eligibleTickers but have null/undefined/invalid metrics
      const portfolioSymbols = currentPortfolio
        .map((s) => s?.symbol?.toUpperCase().trim())
        .filter(Boolean);

      const missingTickers = portfolioSymbols.filter((symbol) => {
        // Check if already in portfolioTickersMetrics
        if (portfolioTickersMetrics.has(symbol)) {
          return false;
        }

        // Check if in eligibleTickers with valid metrics
        const eligibleTicker = eligibleTickersMap.get(symbol);
        if (eligibleTicker) {
          const volatility = eligibleTicker.volatility;
          const expected_return = eligibleTicker.expected_return;
          // If metrics are valid, we don't need to warn
          if (
            volatility != null &&
            expected_return != null &&
            typeof volatility === "number" &&
            typeof expected_return === "number" &&
            !isNaN(volatility) &&
            !isNaN(expected_return) &&
            isFinite(volatility) &&
            isFinite(expected_return)
          ) {
            return false;
          }
        }

        // Missing valid metrics for this ticker
        return true;
      });

      if (missingTickers.length > 1) {
        console.warn(
          `[PortfolioOptimization] ⚠️ Some portfolio tickers are missing metrics; fetching via ticker-metrics batch:`,
          missingTickers,
        );

        // Fetch missing metrics via backend batch endpoint and populate portfolioTickersMetrics
        const fetchMissingMetrics = async () => {
          try {
            const response = await fetch(API_ENDPOINTS.TICKER_METRICS, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ tickers: missingTickers }),
            });

            if (!response.ok) {
              console.warn(
                "[PortfolioOptimization] Ticker metrics batch request failed:",
                response.status,
                response.statusText,
              );
              return;
            }

            const data = await response.json();
            const mu = data?.mu;
            const sigma = data?.sigma;

            if (
              !mu ||
              !sigma ||
              typeof mu !== "object" ||
              typeof sigma !== "object"
            ) {
              console.warn(
                "[PortfolioOptimization] Ticker metrics response missing mu/sigma:",
                data,
              );
              return;
            }

            setPortfolioTickersMetrics((prev) => {
              const updated = new Map(prev);
              missingTickers.forEach((symbol) => {
                const key = symbol.toUpperCase().trim();
                const expected_return =
                  typeof mu[key] === "number" ? mu[key] : null;
                const volatility =
                  typeof sigma[key]?.[key] === "number"
                    ? Math.sqrt(Math.max(0, sigma[key][key]))
                    : null;
                if (
                  expected_return != null &&
                  volatility != null &&
                  isFinite(expected_return) &&
                  isFinite(volatility)
                ) {
                  updated.set(key, {
                    volatility,
                    expected_return,
                    company_name: key,
                    sector: undefined,
                  });
                }
              });
              return updated;
            });
          } catch (err) {
            console.warn(
              "[PortfolioOptimization] Error fetching missing ticker metrics:",
              err,
            );
          }
        };

        fetchMissingMetrics();
      } else if (missingTickers.length === 1) {
        // With the current backend design, ticker-metrics requires at least 2 tickers
        // For a single missing ticker we keep the warning but avoid sending an invalid request
        console.warn(
          "[PortfolioOptimization] Single missing ticker cannot be fetched via batch endpoint:",
          missingTickers[0],
        );
      }
    };

    checkMissingPortfolioTickers();
     
  }, [currentPortfolio, eligibleTickers, portfolioTickersMetrics]);

  const efficientFrontierDomain = useMemo(() => {
    try {
      const allPoints: Array<{ risk: number; return: number }> = [];
      const portfolioPointsForMargin: Array<{ risk: number; return: number }> = [];

      // Get risk-free rate for CML origin
      const riskFreeRate = mvoResults?.metadata?.risk_free_rate;

      // Only include risk-free rate point if CML is visible
      if (visibleSeries.cml && isFigure(riskFreeRate)) {
        allPoints.push({ risk: 0, return: riskFreeRate });
      }

      // Only include random portfolios if visible
      if (
        visibleSeries.randomPortfolios &&
        randomPortfolios &&
        Array.isArray(randomPortfolios)
      ) {
        randomPortfolios.forEach((p) => {
          if (
            p &&
            typeof p.risk === "number" &&
            typeof p.return === "number" &&
            !isNaN(p.risk) &&
            !isNaN(p.return) &&
            isFinite(p.risk) &&
            isFinite(p.return)
          ) {
            allPoints.push({ risk: p.risk, return: p.return });
          }
        });
      }

      // Only include efficient frontier if visible
      if (
        visibleSeries.efficientFrontier &&
        efficientFrontier &&
        Array.isArray(efficientFrontier)
      ) {
        efficientFrontier.forEach((p) => {
          if (
            p &&
            typeof p.risk === "number" &&
            typeof p.return === "number" &&
            !isNaN(p.risk) &&
            !isNaN(p.return) &&
            isFinite(p.risk) &&
            isFinite(p.return)
          ) {
            allPoints.push({ risk: p.risk, return: p.return });
          }
        });
      }

      // Only include CML points if visible
      if (
        visibleSeries.cml &&
        mvoResults?.capital_market_line &&
        Array.isArray(mvoResults.capital_market_line)
      ) {
        mvoResults.capital_market_line.forEach((p) => {
          if (
            p &&
            typeof p.risk === "number" &&
            typeof p.return === "number" &&
            !isNaN(p.risk) &&
            !isNaN(p.return) &&
            isFinite(p.risk) &&
            isFinite(p.return)
          ) {
            allPoints.push({ risk: p.risk, return: p.return });
          }
        });
      }

      // Include current portfolio if visible
      if (visibleSeries.currentPortfolio) {
        if (tripleOptimizationResults?.current_portfolio?.metrics) {
          const risk = tripleOptimizationResults.current_portfolio.metrics.risk;
          const ret =
            tripleOptimizationResults.current_portfolio.metrics.expected_return;
          if (
            typeof risk === "number" &&
            typeof ret === "number" &&
            !isNaN(risk) &&
            !isNaN(ret) &&
            isFinite(risk) &&
            isFinite(ret)
          ) {
            allPoints.push({ risk, return: ret });
            portfolioPointsForMargin.push({ risk, return: ret });
          }
        } else if (mvoResults?.current_portfolio?.metrics) {
          const risk = mvoResults.current_portfolio.metrics.risk;
          const ret = mvoResults.current_portfolio.metrics.expected_return;
          if (
            typeof risk === "number" &&
            typeof ret === "number" &&
            !isNaN(risk) &&
            !isNaN(ret) &&
            isFinite(risk) &&
            isFinite(ret)
          ) {
            allPoints.push({ risk, return: ret });
            portfolioPointsForMargin.push({ risk, return: ret });
          }
        } else if (
          currentMetrics &&
          typeof currentMetrics.risk === "number" &&
          typeof currentMetrics.expectedReturn === "number" &&
          !isNaN(currentMetrics.risk) &&
          !isNaN(currentMetrics.expectedReturn) &&
          isFinite(currentMetrics.risk) &&
          isFinite(currentMetrics.expectedReturn)
        ) {
          allPoints.push({
            risk: currentMetrics.risk,
            return: currentMetrics.expectedReturn,
          });
          portfolioPointsForMargin.push({
            risk: currentMetrics.risk,
            return: currentMetrics.expectedReturn,
          });
        }
      }

      // Include weights-optimized portfolio if visible
      if (
        visibleSeries.weightsOptimized &&
        tripleOptimizationResults?.weights_optimized_portfolio
          ?.optimized_portfolio?.metrics
      ) {
        const risk =
          tripleOptimizationResults.weights_optimized_portfolio
            .optimized_portfolio.metrics.risk;
        const ret =
          tripleOptimizationResults.weights_optimized_portfolio
            .optimized_portfolio.metrics.expected_return;
        if (
          typeof risk === "number" &&
          typeof ret === "number" &&
          !isNaN(risk) &&
          !isNaN(ret) &&
          isFinite(risk) &&
          isFinite(ret)
        ) {
          allPoints.push({ risk, return: ret });
          portfolioPointsForMargin.push({ risk, return: ret });
        }
      }

      // Include market-optimized portfolio if visible
      if (
        visibleSeries.marketOptimized &&
        tripleOptimizationResults?.market_optimized_portfolio
          ?.optimized_portfolio?.metrics
      ) {
        const risk =
          tripleOptimizationResults.market_optimized_portfolio
            .optimized_portfolio.metrics.risk;
        const ret =
          tripleOptimizationResults.market_optimized_portfolio
            .optimized_portfolio.metrics.expected_return;
        if (
          typeof risk === "number" &&
          typeof ret === "number" &&
          !isNaN(risk) &&
          !isNaN(ret) &&
          isFinite(risk) &&
          isFinite(ret)
        ) {
          allPoints.push({ risk, return: ret });
          portfolioPointsForMargin.push({ risk, return: ret });
        }
      }

      // Only include inefficient frontier if visible
      if (
        visibleSeries.inefficientFrontier &&
        inefficientFrontier &&
        Array.isArray(inefficientFrontier)
      ) {
        inefficientFrontier.forEach((p) => {
          if (
            p &&
            typeof p.risk === "number" &&
            typeof p.return === "number" &&
            !isNaN(p.risk) &&
            !isNaN(p.return) &&
            isFinite(p.risk) &&
            isFinite(p.return)
          ) {
            allPoints.push({ risk: p.risk, return: p.return });
          }
        });
      }

      const defaultDomain = {
        x: [0, 0.5] as [number, number],
        y: [0, 0.3] as [number, number],
      };

      if (allPoints.length === 0) {
        // Build domain from portfolio only when no other data
        const portfolioOnly: Array<{ risk: number; return: number }> = [];
        if (tripleOptimizationResults?.current_portfolio?.metrics) {
          const risk = tripleOptimizationResults.current_portfolio.metrics.risk;
          const ret =
            tripleOptimizationResults.current_portfolio.metrics.expected_return;
          if (isFinite(risk) && isFinite(ret)) {
            portfolioOnly.push({ risk, return: ret });
          }
        } else if (mvoResults?.current_portfolio?.metrics) {
          const risk = mvoResults.current_portfolio.metrics.risk;
          const ret = mvoResults.current_portfolio.metrics.expected_return;
          if (isFinite(risk) && isFinite(ret)) {
            portfolioOnly.push({ risk, return: ret });
          }
        } else if (
          currentMetrics &&
          typeof currentMetrics.risk === "number" &&
          typeof currentMetrics.expectedReturn === "number"
        ) {
          portfolioOnly.push({
            risk: currentMetrics.risk,
            return: currentMetrics.expectedReturn,
          });
        }
        if (
          tripleOptimizationResults?.weights_optimized_portfolio
            ?.optimized_portfolio?.metrics
        ) {
          const m =
            tripleOptimizationResults.weights_optimized_portfolio
              .optimized_portfolio.metrics;
          if (isFinite(m.risk) && isFinite(m.expected_return)) {
            portfolioOnly.push({ risk: m.risk, return: m.expected_return });
          }
        }
        if (
          tripleOptimizationResults?.market_optimized_portfolio
            ?.optimized_portfolio?.metrics
        ) {
          const m =
            tripleOptimizationResults.market_optimized_portfolio
              .optimized_portfolio.metrics;
          if (isFinite(m.risk) && isFinite(m.expected_return)) {
            portfolioOnly.push({ risk: m.risk, return: m.expected_return });
          }
        }
        if (portfolioOnly.length > 0) {
          const pr = portfolioOnly.map((p) => p.risk).filter((r) => isFinite(r));
          const pret = portfolioOnly
            .map((p) => p.return)
            .filter((r) => isFinite(r));
          if (pr.length > 0 && pret.length > 0) {
            let pMinR = Math.min(...pr);
            let pMaxR = Math.max(...pr);
            let pMinRet = Math.min(...pret);
            let pMaxRet = Math.max(...pret);
            let pRiskRange = pMaxR - pMinR;
            let pRetRange = pMaxRet - pMinRet;
            if (pRiskRange <= 0) {
              const c = (pMinR + pMaxR) / 2;
              pMinR = Math.max(0, c - 0.05);
              pMaxR = c + 0.05;
              pRiskRange = pMaxR - pMinR;
            }
            if (pRetRange <= 0) {
              const c = (pMinRet + pMaxRet) / 2;
              pMinRet = c - 0.05;
              pMaxRet = c + 0.05;
              pRetRange = pMaxRet - pMinRet;
            }
            const pad = 0.35;
            return {
              x: [
                Math.max(0, pMinR - pRiskRange * pad),
                pMaxR + pRiskRange * pad,
              ] as [number, number],
              y: [
                pMinRet - pRetRange * pad,
                pMaxRet + pRetRange * pad,
              ] as [number, number],
            };
          }
        }
        return defaultDomain;
      }

      const risks = allPoints.map((p) => p.risk).filter((r) => isFinite(r));
      const returns = allPoints
        .map((p) => p.return)
        .filter((r) => isFinite(r));

      if (risks.length === 0 || returns.length === 0) {
        return defaultDomain;
      }

      const pct = (arr: number[], p: number) => {
        if (arr.length === 0) return 0;
        const sorted = [...arr].sort((a, b) => a - b);
        const i = (p / 100) * (sorted.length - 1);
        const lo = Math.floor(i);
        const hi = Math.ceil(i);
        if (lo === hi) return sorted[lo];
        return sorted[lo] + (i - lo) * (sorted[hi] - sorted[lo]);
      };

      // Percentile-based range so chart focuses on main cluster; expand to include all portfolio points
      const riskP5 = pct(risks, 5);
      const riskP95 = pct(risks, 95);
      const retP5 = pct(returns, 5);
      const retP95 = pct(returns, 95);
      const portfolioRisks = portfolioPointsForMargin.map((p) => p.risk);
      const portfolioRets = portfolioPointsForMargin.map((p) => p.return);

      let minRisk =
        portfolioRisks.length > 0
          ? Math.min(riskP5, ...portfolioRisks)
          : riskP5;
      let maxRisk =
        portfolioRisks.length > 0
          ? Math.max(riskP95, ...portfolioRisks)
          : riskP95;
      let minRet =
        portfolioRets.length > 0
          ? Math.min(retP5, ...portfolioRets)
          : retP5;
      let maxRet =
        portfolioRets.length > 0
          ? Math.max(retP95, ...portfolioRets)
          : retP95;

      if (
        !isFinite(minRisk) ||
        !isFinite(maxRisk) ||
        !isFinite(minRet) ||
        !isFinite(maxRet)
      ) {
        return defaultDomain;
      }

      // Ensure there's a valid range; handle zero-range (single point) with ±5% domain
      let riskRange = maxRisk - minRisk;
      let retRange = maxRet - minRet;
      if (riskRange <= 0) {
        const center = (minRisk + maxRisk) / 2;
        minRisk = Math.max(0, center - 0.05);
        maxRisk = center + 0.05;
        riskRange = maxRisk - minRisk;
      }
      if (retRange <= 0) {
        const center = (minRet + maxRet) / 2;
        minRet = center - 0.05;
        maxRet = center + 0.05;
        retRange = maxRet - minRet;
      }

      // Use 35% padding for better visibility
      const padding = 0.35;

      let yMin = minRet - retRange * padding;
      let yMax = maxRet + retRange * padding;

      // For X-axis: Start from 0 to show CML origin
      let xMin = Math.max(0, minRisk - riskRange * padding);
      let xMax = maxRisk + riskRange * padding;

      // Portfolio margin: ensure portfolio points are at least 10% inside the domain
      const portfolioMargin = 0.1;
      let xSpan = xMax - xMin;
      let ySpan = yMax - yMin;
      for (const p of portfolioPointsForMargin) {
        const r = p.risk;
        const ret = p.return;
        if (r <= xMin + xSpan * portfolioMargin) {
          xMin = Math.max(0, r - xSpan * portfolioMargin);
          xSpan = xMax - xMin;
        }
        if (r >= xMax - xSpan * portfolioMargin) {
          xMax = r + xSpan * portfolioMargin;
          xSpan = xMax - xMin;
        }
        if (ret <= yMin + ySpan * portfolioMargin) {
          yMin = ret - ySpan * portfolioMargin;
          ySpan = yMax - yMin;
        }
        if (ret >= yMax - ySpan * portfolioMargin) {
          yMax = ret + ySpan * portfolioMargin;
          ySpan = yMax - yMin;
        }
      }

      const domain = {
        x: [xMin, xMax] as [number, number],
        y: [yMin, yMax] as [number, number],
      };

      return domain;
    } catch (error) {
      console.error("Error calculating efficientFrontierDomain:", error);
      return {
        x: [0, 0.5] as [number, number],
        y: [0, 0.3] as [number, number],
      };
    }
  }, [
    randomPortfolios,
    efficientFrontier,
    inefficientFrontier,
    mvoResults,
    tripleOptimizationResults,
    currentMetrics,
    visibleSeries,
  ]);

  // Zoom functions for eligible tickers
  const zoomInEligibleTickers = useCallback(() => {
    setEligibleTickersZoomLevel((prev) => Math.min(prev * 1.5, 10));
  }, []);

  const zoomOutEligibleTickers = useCallback(() => {
    setEligibleTickersZoomLevel((prev) => {
      // Default is 1; allow zoom out to 0.5 (one step) or 0.333 (two steps)
      const newLevel = Math.max(prev / 1.5, 0.333);
      return newLevel;
    });
  }, []);

  const resetEligibleTickersZoom = useCallback(() => {
    setEligibleTickersZoomLevel(1);
  }, []);

  // Zoom functions for efficient frontier
  const zoomInEfficientFrontier = useCallback(() => {
    setEfficientFrontierZoomLevel((prev) => Math.min(prev * 1.5, 10));
  }, []);

  const zoomOutEfficientFrontier = useCallback(() => {
    setEfficientFrontierZoomLevel((prev) => Math.max(prev / 1.5, 1));
  }, []);

  const resetEfficientFrontierZoom = useCallback(() => {
    setEfficientFrontierZoomLevel(1);
  }, []);

  // Box zoom handlers for eligible tickers chart - Standard Recharts ReferenceArea approach
  const handleEligibleTickersMouseDown = useCallback((e: any) => {
    if (!e || !e.activeCoordinate) return;
    // Recharts provides pixel coordinates in activeCoordinate
    const xValue = e.activeCoordinate?.x;
    const yValue = e.activeCoordinate?.y;
    if (xValue === undefined || yValue === undefined) return;

    // Convert pixel coordinates to data coordinates using chart dimensions
    // We need to get the actual data values from the chart
    const chartX = e.chartX;
    const chartY = e.chartY;
    if (chartX === undefined || chartY === undefined) return;

    setIsEligibleTickersSelecting(true);
    setEligibleTickersSelectionBox({
      start: { x: chartX, y: chartY },
      end: undefined,
    });
  }, []);

  const handleEligibleTickersMouseMove = useCallback(
    (e: any) => {
      if (!isEligibleTickersSelecting || !e) return;
      const chartX = e.chartX;
      const chartY = e.chartY;
      if (chartX === undefined || chartY === undefined) return;

      // Update pixel coordinates for visual feedback
      setEligibleTickersSelectionBox((prev) =>
        prev
          ? {
              ...prev,
              end: { x: chartX, y: chartY },
            }
          : null,
      );

      // Convert to data coordinates for ReferenceArea display (real-time feedback)
      const domain = eligibleTickersCurrentDomain || eligibleTickersDomain;
      if (
        domain &&
        domain.x &&
        domain.y &&
        eligibleTickersSelectionBox?.start
      ) {
        try {
          // Get actual chart container dimensions
          const container = e.currentTarget?.closest(
            ".recharts-wrapper",
          ) as HTMLElement;
          const chartWidth = container?.clientWidth || 800;
          const chartHeight = container?.clientHeight || 400;

          // Margins matching ScatterChart margin prop
          const marginLeft = 48;
          const marginRight = 32;
          const marginTop = 24;
          const marginBottom = 64;
          const plotWidth = chartWidth - marginLeft - marginRight;
          const plotHeight = chartHeight - marginTop - marginBottom;

          if (plotWidth <= 0 || plotHeight <= 0) return; // Invalid dimensions

          // Get numeric domain values
          const domainX: [number, number] = Array.isArray(domain.x)
            ? [
                typeof domain.x[0] === "number" ? domain.x[0] : 0,
                typeof domain.x[1] === "number"
                  ? domain.x[1]
                  : typeof domain.x[1] === "string" && domain.x[1] === "dataMax"
                    ? 1.4
                    : 1,
              ]
            : [0, 1];

          const domainY: [number, number] = Array.isArray(domain.y)
            ? [
                typeof domain.y[0] === "number" ? domain.y[0] : 0,
                typeof domain.y[1] === "number"
                  ? domain.y[1]
                  : typeof domain.y[1] === "string" && domain.y[1] === "dataMax"
                    ? 1
                    : 1,
              ]
            : [0, 1];

          // Convert pixel to data coordinates
          const startXData =
            domainX[0] +
            ((eligibleTickersSelectionBox.start.x - marginLeft) / plotWidth) *
              (domainX[1] - domainX[0]);
          const startYData =
            domainY[1] -
            ((eligibleTickersSelectionBox.start.y - marginTop) / plotHeight) *
              (domainY[1] - domainY[0]);
          const endXData =
            domainX[0] +
            ((chartX - marginLeft) / plotWidth) * (domainX[1] - domainX[0]);
          const endYData =
            domainY[1] -
            ((chartY - marginTop) / plotHeight) * (domainY[1] - domainY[0]);

          setEligibleTickersSelectionBoxData({
            start: { x: startXData, y: startYData },
            end: { x: endXData, y: endYData },
          });
        } catch (error) {
          // Silently fail - will convert in mouseUp
          console.debug("Error converting coordinates in mouseMove:", error);
        }
      }
    },
    [
      isEligibleTickersSelecting,
      eligibleTickersSelectionBox,
      eligibleTickersDomain,
      eligibleTickersCurrentDomain,
    ],
  );

  const handleEligibleTickersMouseUp = useCallback(
    (e: any) => {
      if (
        !isEligibleTickersSelecting ||
        !eligibleTickersSelectionBox?.start ||
        !eligibleTickersSelectionBox?.end
      ) {
        setIsEligibleTickersSelecting(false);
        setEligibleTickersSelectionBox(null);
        setEligibleTickersSelectionBoxData(null);
        return;
      }

      const domain = eligibleTickersCurrentDomain || eligibleTickersDomain;
      if (!domain || !domain.x || !domain.y) {
        setIsEligibleTickersSelecting(false);
        setEligibleTickersSelectionBox(null);
        setEligibleTickersSelectionBoxData(null);
        return;
      }
      const start = eligibleTickersSelectionBox.start;
      const end = eligibleTickersSelectionBox.end;

      // Get actual chart container dimensions
      let chartWidth = 800; // Fallback
      let chartHeight = 400; // Fallback
      try {
        const container = e?.currentTarget?.closest(
          ".recharts-wrapper",
        ) as HTMLElement;
        if (container) {
          chartWidth = container.clientWidth;
          chartHeight = container.clientHeight;
        }
      } catch (error) {
        console.debug("Could not get container dimensions, using fallback");
      }

      // Margins matching ScatterChart margin prop (line 1644)
      const marginLeft = 48;
      const marginRight = 32;
      const marginTop = 24;
      const marginBottom = 64;
      const plotWidth = chartWidth - marginLeft - marginRight;
      const plotHeight = chartHeight - marginTop - marginBottom;

      // Get numeric domain values
      const domainX: [number, number] = Array.isArray(domain.x)
        ? [
            typeof domain.x[0] === "number" ? domain.x[0] : 0,
            typeof domain.x[1] === "number"
              ? domain.x[1]
              : typeof domain.x[1] === "string" && domain.x[1] === "dataMax"
                ? 1.4
                : 1,
          ]
        : [0, 1];

      const domainY: [number, number] = Array.isArray(domain.y)
        ? [
            typeof domain.y[0] === "number" ? domain.y[0] : 0,
            typeof domain.y[1] === "number"
              ? domain.y[1]
              : typeof domain.y[1] === "string" && domain.y[1] === "dataMax"
                ? 1
                : 1,
          ]
        : [0, 1];

      // Convert pixel coordinates to data coordinates
      // X-axis: left to right, data increases with pixel
      const startXData =
        domainX[0] +
        ((start.x - marginLeft) / plotWidth) * (domainX[1] - domainX[0]);
      const endXData =
        domainX[0] +
        ((end.x - marginLeft) / plotWidth) * (domainX[1] - domainX[0]);

      // Y-axis: top to bottom, data decreases with pixel (inverted)
      const startYData =
        domainY[1] -
        ((start.y - marginTop) / plotHeight) * (domainY[1] - domainY[0]);
      const endYData =
        domainY[1] -
        ((end.y - marginTop) / plotHeight) * (domainY[1] - domainY[0]);

      // Calculate new domain from data coordinates
      const minX = Math.min(startXData, endXData);
      const maxX = Math.max(startXData, endXData);
      const minY = Math.min(startYData, endYData);
      const maxY = Math.max(startYData, endYData);

      // Ensure minimum zoom size (at least 5% of current domain range)
      const domainRangeX = domainX[1] - domainX[0];
      const domainRangeY = domainY[1] - domainY[0];
      const minSizeX = domainRangeX * 0.05;
      const minSizeY = domainRangeY * 0.05;

      if (maxX - minX < minSizeX || maxY - minY < minSizeY) {
        setIsEligibleTickersSelecting(false);
        setEligibleTickersSelectionBox(null);
        setEligibleTickersSelectionBoxData(null);
        return;
      }

      // New domain is the selected data coordinates
      const newDomainX: [number, number] = [minX, maxX];
      const newDomainY: [number, number] = [minY, maxY];

      // Save to history (save the domain we're zooming FROM)
      setEligibleTickersZoomHistory((prev) => [
        ...prev,
        { x: domainX, y: domainY },
      ]);
      setEligibleTickersCurrentDomain({ x: newDomainX, y: newDomainY });

      setIsEligibleTickersSelecting(false);
      setEligibleTickersSelectionBox(null);
      setEligibleTickersSelectionBoxData(null);
    },
    [
      isEligibleTickersSelecting,
      eligibleTickersSelectionBox,
      eligibleTickersDomain,
      eligibleTickersCurrentDomain,
    ],
  );

  const resetEligibleTickersBoxZoom = useCallback(() => {
    setEligibleTickersCurrentDomain(null);
    setEligibleTickersZoomHistory([]);
    setEligibleTickersSelectionBox(null);
    setEligibleTickersSelectionBoxData(null);
    setIsEligibleTickersSelecting(false);
  }, []);

  const zoomBackEligibleTickers = useCallback(() => {
    if (eligibleTickersZoomHistory.length > 0) {
      const previousDomain =
        eligibleTickersZoomHistory[eligibleTickersZoomHistory.length - 1];
      setEligibleTickersZoomHistory((prev) => prev.slice(0, -1));
      setEligibleTickersCurrentDomain(previousDomain);
    } else {
      resetEligibleTickersBoxZoom();
    }
  }, [eligibleTickersZoomHistory, resetEligibleTickersBoxZoom]);

  // Store chart ref for coordinate conversion
  const efficientFrontierChartRef = useRef<{
    xScale?: any;
    yScale?: any;
    width?: number;
    height?: number;
    offset?: any;
  } | null>(null);

  // Helper function to convert plot-area pixel coordinates to data coordinates
  const convertPlotPixelToData = useCallback(
    (
      pixelX: number,
      pixelY: number,
      domain: {
        x: [number, number] | string[];
        y: [number, number] | string[];
      },
      plotWidth: number,
      plotHeight: number,
    ): { x: number; y: number } | null => {
      try {
        // Get numeric domain values
        const domainX: [number, number] = Array.isArray(domain.x)
          ? [
              typeof domain.x[0] === "number" ? domain.x[0] : 0,
              typeof domain.x[1] === "number"
                ? domain.x[1]
                : typeof domain.x[1] === "string" && domain.x[1] === "dataMax"
                  ? 1
                  : 1,
            ]
          : [0, 1];

        const domainY: [number, number] = Array.isArray(domain.y)
          ? [
              typeof domain.y[0] === "number" ? domain.y[0] : 0,
              typeof domain.y[1] === "number"
                ? domain.y[1]
                : typeof domain.y[1] === "string" && domain.y[1] === "dataMax"
                  ? 1
                  : 1,
            ]
          : [0, 1];

        if (plotWidth <= 0 || plotHeight <= 0) return null;

        // Convert plot-area pixel coordinates to data coordinates
        // X-axis: left to right, data increases with pixel
        const xData =
          domainX[0] + (pixelX / plotWidth) * (domainX[1] - domainX[0]);
        // Y-axis: top to bottom, data decreases with pixel (inverted)
        const yData =
          domainY[1] - (pixelY / plotHeight) * (domainY[1] - domainY[0]);

        return { x: xData, y: yData };
      } catch (error) {
        console.debug("Error converting plot pixel to data:", error);
        return null;
      }
    },
    [],
  );

  // Box zoom handlers for efficient frontier chart - Standard Recharts ReferenceArea approach
  const handleEfficientFrontierMouseDown = useCallback(
    (e: any) => {
      if (!e) return;

      // Prefer activeCoordinate - it's already relative to plot area (excluding margins)
      // This is the most reliable coordinate source
      let plotX: number | undefined;
      let plotY: number | undefined;
      let isPlotAreaRelative = false;

      if (e.activeCoordinate) {
        // activeCoordinate is relative to plot area (excluding margins) - this is what we want
        plotX = e.activeCoordinate.x;
        plotY = e.activeCoordinate.y;
        isPlotAreaRelative = true;
      } else if (e.chartX !== undefined && e.chartY !== undefined) {
        // chartX/chartY are relative to chart container (including margins)
        // We need to get container dimensions and subtract margins
        try {
          const container = e.currentTarget?.closest(
            ".recharts-wrapper",
          ) as HTMLElement;
          if (container) {
            const chartWidth = container.clientWidth;
            const chartHeight = container.clientHeight;

            // Margins matching ComposedChart margin prop (line 2275)
            const marginLeft = 56;
            const marginTop = 24;

            // Convert container coordinates to plot-area coordinates
            plotX = e.chartX - marginLeft;
            plotY = e.chartY - marginTop;
            isPlotAreaRelative = true;
          }
        } catch (error) {
          console.debug(
            "Could not convert chartX/chartY to plot coordinates:",
            error,
          );
          return;
        }
      }

      if (plotX === undefined || plotY === undefined) return;

      // Get domain and plot dimensions for conversion
      const domain = efficientFrontierCurrentDomain || efficientFrontierDomain;
      if (!domain || !domain.x || !domain.y) return;

      try {
        const container = e.currentTarget?.closest(
          ".recharts-wrapper",
        ) as HTMLElement;
        const chartWidth = container?.clientWidth || 800;
        const chartHeight = container?.clientHeight || 400;

        const marginLeft = 56;
        const marginRight = 32;
        const marginTop = 24;
        const marginBottom = 64;
        const plotWidth = chartWidth - marginLeft - marginRight;
        const plotHeight = chartHeight - marginTop - marginBottom;

        // Convert to data coordinates immediately
        const dataCoords = convertPlotPixelToData(
          plotX,
          plotY,
          domain,
          plotWidth,
          plotHeight,
        );
        if (!dataCoords) return;

        setIsEfficientFrontierSelecting(true);
        setEfficientFrontierSelectionBox({
          start: {
            x: plotX,
            y: plotY,
            isPixel: true,
            isPlotAreaRelative: true,
          },
          end: undefined,
        });
        // Store data coordinates for ReferenceArea
        setEfficientFrontierSelectionBoxData({
          start: dataCoords,
          end: dataCoords, // Initially same as start
        });
      } catch (error) {
        console.debug("Error in handleEfficientFrontierMouseDown:", error);
      }
    },
    [
      efficientFrontierCurrentDomain,
      efficientFrontierDomain,
      convertPlotPixelToData,
    ],
  );

  const handleEfficientFrontierMouseMove = useCallback(
    (e: any) => {
      if (
        !isEfficientFrontierSelecting ||
        !e ||
        !efficientFrontierSelectionBox?.start
      )
        return;

      // Prefer activeCoordinate - it's already relative to plot area (excluding margins)
      let plotX: number | undefined;
      let plotY: number | undefined;

      if (e.activeCoordinate) {
        // activeCoordinate is relative to plot area - this is what we want
        plotX = e.activeCoordinate.x;
        plotY = e.activeCoordinate.y;
      } else if (e.chartX !== undefined && e.chartY !== undefined) {
        // chartX/chartY are relative to chart container (including margins)
        // Convert to plot-area coordinates
        try {
          const container = e.currentTarget?.closest(
            ".recharts-wrapper",
          ) as HTMLElement;
          if (container) {
            const marginLeft = 56;
            const marginTop = 24;

            plotX = e.chartX - marginLeft;
            plotY = e.chartY - marginTop;
          }
        } catch (error) {
          console.debug(
            "Could not convert chartX/chartY to plot coordinates in mouseMove:",
            error,
          );
          return;
        }
      }

      if (plotX === undefined || plotY === undefined) return;

      // Update pixel coordinates for tracking
      setEfficientFrontierSelectionBox((prev) =>
        prev
          ? {
              ...prev,
              end: {
                x: plotX!,
                y: plotY!,
                isPixel: true,
                isPlotAreaRelative: true,
              },
            }
          : null,
      );

      // Convert to data coordinates for ReferenceArea display (real-time feedback)
      const domain = efficientFrontierCurrentDomain || efficientFrontierDomain;
      if (
        domain &&
        domain.x &&
        domain.y &&
        efficientFrontierSelectionBox.start
      ) {
        try {
          const container = e.currentTarget?.closest(
            ".recharts-wrapper",
          ) as HTMLElement;
          const chartWidth = container?.clientWidth || 800;
          const chartHeight = container?.clientHeight || 400;

          const marginLeft = 56;
          const marginRight = 32;
          const marginTop = 24;
          const marginBottom = 64;
          const plotWidth = chartWidth - marginLeft - marginRight;
          const plotHeight = chartHeight - marginTop - marginBottom;

          if (plotWidth <= 0 || plotHeight <= 0) return;

          // Convert start coordinates (should already be plot-area relative)
          const startPlotX = efficientFrontierSelectionBox.start
            .isPlotAreaRelative
            ? efficientFrontierSelectionBox.start.x
            : efficientFrontierSelectionBox.start.x - marginLeft;
          const startPlotY = efficientFrontierSelectionBox.start
            .isPlotAreaRelative
            ? efficientFrontierSelectionBox.start.y
            : efficientFrontierSelectionBox.start.y - marginTop;

          // Convert both start and end to data coordinates
          const startDataCoords = convertPlotPixelToData(
            startPlotX,
            startPlotY,
            domain,
            plotWidth,
            plotHeight,
          );
          const endDataCoords = convertPlotPixelToData(
            plotX,
            plotY,
            domain,
            plotWidth,
            plotHeight,
          );

          if (startDataCoords && endDataCoords) {
            setEfficientFrontierSelectionBoxData({
              start: startDataCoords,
              end: endDataCoords,
            });
          }
        } catch (error) {
          console.debug("Error converting coordinates in mouseMove:", error);
        }
      }
    },
    [
      isEfficientFrontierSelecting,
      efficientFrontierSelectionBox,
      efficientFrontierDomain,
      efficientFrontierCurrentDomain,
      convertPlotPixelToData,
    ],
  );

  const handleEfficientFrontierMouseUp = useCallback(
    (e: any) => {
      if (
        !isEfficientFrontierSelecting ||
        !efficientFrontierSelectionBox?.start ||
        !efficientFrontierSelectionBox?.end
      ) {
        setIsEfficientFrontierSelecting(false);
        setEfficientFrontierSelectionBox(null);
        setEfficientFrontierSelectionBoxData(null);
        return;
      }

      const domain = efficientFrontierCurrentDomain || efficientFrontierDomain;
      if (!domain || !domain.x || !domain.y) {
        setIsEfficientFrontierSelecting(false);
        setEfficientFrontierSelectionBox(null);
        setEfficientFrontierSelectionBoxData(null);
        return;
      }

      // Get current domain values
      const currentDomainX: [number, number] = Array.isArray(domain.x)
        ? [
            typeof domain.x[0] === "number" ? domain.x[0] : 0,
            typeof domain.x[1] === "number"
              ? domain.x[1]
              : typeof domain.x[1] === "string" && domain.x[1] === "dataMax"
                ? 1
                : 1,
          ]
        : [0, 1];

      const currentDomainY: [number, number] = Array.isArray(domain.y)
        ? [
            typeof domain.y[0] === "number" ? domain.y[0] : 0,
            typeof domain.y[1] === "number"
              ? domain.y[1]
              : typeof domain.y[1] === "string" && domain.y[1] === "dataMax"
                ? 1
                : 1,
          ]
        : [0, 1];

      // Use the data coordinates from selectionBoxData if available (most accurate)
      // Otherwise convert from pixel coordinates
      let startXData: number;
      let endXData: number;
      let startYData: number;
      let endYData: number;

      if (efficientFrontierSelectionBoxData) {
        // Use pre-converted data coordinates (most reliable)
        startXData = efficientFrontierSelectionBoxData.start.x;
        startYData = efficientFrontierSelectionBoxData.start.y;
        endXData = efficientFrontierSelectionBoxData.end.x;
        endYData = efficientFrontierSelectionBoxData.end.y;
      } else {
        // Fallback: convert from pixel coordinates
        const start = efficientFrontierSelectionBox.start;
        const end = efficientFrontierSelectionBox.end;

        // Get actual chart container dimensions
        let chartWidth = 800; // Fallback
        let chartHeight = 400; // Fallback
        try {
          const container = e?.currentTarget?.closest(
            ".recharts-wrapper",
          ) as HTMLElement;
          if (container) {
            chartWidth = container.clientWidth;
            chartHeight = container.clientHeight;
          }
        } catch (error) {
          console.debug("Could not get container dimensions, using fallback");
        }

        const marginLeft = 56;
        const marginRight = 32;
        const marginTop = 24;
        const marginBottom = 64;
        const plotWidth = chartWidth - marginLeft - marginRight;
        const plotHeight = chartHeight - marginTop - marginBottom;

        if (plotWidth <= 0 || plotHeight <= 0) {
          setIsEfficientFrontierSelecting(false);
          setEfficientFrontierSelectionBox(null);
          setEfficientFrontierSelectionBoxData(null);
          return;
        }

        // Convert plot-area pixel coordinates to data coordinates
        const startPlotX = start.isPlotAreaRelative
          ? start.x
          : start.x - marginLeft;
        const startPlotY = start.isPlotAreaRelative
          ? start.y
          : start.y - marginTop;
        const endPlotX = end.isPlotAreaRelative ? end.x : end.x - marginLeft;
        const endPlotY = end.isPlotAreaRelative ? end.y : end.y - marginTop;

        const startCoords = convertPlotPixelToData(
          startPlotX,
          startPlotY,
          domain,
          plotWidth,
          plotHeight,
        );
        const endCoords = convertPlotPixelToData(
          endPlotX,
          endPlotY,
          domain,
          plotWidth,
          plotHeight,
        );

        if (!startCoords || !endCoords) {
          setIsEfficientFrontierSelecting(false);
          setEfficientFrontierSelectionBox(null);
          setEfficientFrontierSelectionBoxData(null);
          return;
        }

        startXData = startCoords.x;
        startYData = startCoords.y;
        endXData = endCoords.x;
        endYData = endCoords.y;
      }

      const minX = Math.min(startXData, endXData);
      const maxX = Math.max(startXData, endXData);
      const minY = Math.min(startYData, endYData);
      const maxY = Math.max(startYData, endYData);

      // Ensure minimum zoom size (at least 5% of current domain range)
      const domainRangeX = currentDomainX[1] - currentDomainX[0];
      const domainRangeY = currentDomainY[1] - currentDomainY[0];
      const minSizeX = domainRangeX * 0.05;
      const minSizeY = domainRangeY * 0.05;

      if (maxX - minX < minSizeX || maxY - minY < minSizeY) {
        setIsEfficientFrontierSelecting(false);
        setEfficientFrontierSelectionBox(null);
        setEfficientFrontierSelectionBoxData(null);
        return;
      }

      // New domain is the selected data coordinates
      const newDomainX: [number, number] = [minX, maxX];
      const newDomainY: [number, number] = [minY, maxY];

      // Save to history (save the domain we're zooming FROM)
      setEfficientFrontierZoomHistory((prev) => [
        ...prev,
        { x: currentDomainX, y: currentDomainY },
      ]);
      setEfficientFrontierCurrentDomain({ x: newDomainX, y: newDomainY });

      setIsEfficientFrontierSelecting(false);
      setEfficientFrontierSelectionBox(null);
      setEfficientFrontierSelectionBoxData(null);
    },
    [
      isEfficientFrontierSelecting,
      efficientFrontierSelectionBox,
      efficientFrontierSelectionBoxData,
      efficientFrontierDomain,
      efficientFrontierCurrentDomain,
      convertPlotPixelToData,
    ],
  );

  const resetEfficientFrontierBoxZoom = useCallback(() => {
    setEfficientFrontierCurrentDomain(null);
    setEfficientFrontierZoomHistory([]);
    setEfficientFrontierSelectionBox(null);
    setEfficientFrontierSelectionBoxData(null);
    setIsEfficientFrontierSelecting(false);
  }, []);

  const zoomBackEfficientFrontier = useCallback(() => {
    if (efficientFrontierZoomHistory.length > 0) {
      const previousDomain =
        efficientFrontierZoomHistory[efficientFrontierZoomHistory.length - 1];
      setEfficientFrontierZoomHistory((prev) => prev.slice(0, -1));
      setEfficientFrontierCurrentDomain(previousDomain);
    } else {
      resetEfficientFrontierBoxZoom();
    }
  }, [efficientFrontierZoomHistory, resetEfficientFrontierBoxZoom]);

  // Sync currentPortfolio when selectedStocks changes
  useEffect(() => {
    if (selectedStocks && selectedStocks.length > 0) {
      setCurrentPortfolio(selectedStocks);
    }
  }, [selectedStocks]);


  // Store original domain when eligibleTickersDomain changes (for zoom)
  // Lock the original domain once set, only reset if data fundamentally changes
  useEffect(() => {
    if (
      eligibleTickersDomain?.x &&
      eligibleTickersDomain?.y &&
      eligibleTickersDomain.x[0] !== undefined &&
      eligibleTickersDomain.x[1] !== undefined &&
      eligibleTickersDomain.y[0] !== undefined &&
      eligibleTickersDomain.y[1] !== undefined
    ) {
      setEligibleTickersOriginalDomain((prev) => {
        if (!prev) {
          return {
            x: eligibleTickersDomain!.x!,
            y: eligibleTickersDomain!.y!,
          };
        }
        const percentChangeY =
          Math.abs(prev.y[1] - eligibleTickersDomain.y[1]) / prev.y[1];
        const percentChangeX =
          Math.abs(prev.x[1] - eligibleTickersDomain.x[1]) / (prev.x[1] || 1);
        if (percentChangeY > 0.1 || percentChangeX > 0.1) {
          setEligibleTickersZoomLevel(1);
          return {
            x: eligibleTickersDomain!.x!,
            y: eligibleTickersDomain!.y!,
          };
        }
        return prev;
      });
    }
  }, [eligibleTickersDomain]);

  // Store original domain when efficientFrontierDomain changes (for zoom)
  useEffect(() => {
    if (
      efficientFrontierDomain?.y &&
      efficientFrontierDomain.y[0] !== undefined &&
      efficientFrontierDomain.y[1] !== undefined
    ) {
      setEfficientFrontierOriginalDomain((prev) => {
        // Only update if not set yet, or if the domain changed significantly (reset zoom)
        if (
          !prev ||
          Math.abs(prev.y[1] - efficientFrontierDomain.y[1]) > 0.01
        ) {
          // Reset zoom when domain changes significantly
          if (
            prev &&
            Math.abs(prev.y[1] - efficientFrontierDomain.y[1]) > 0.01
          ) {
            setEfficientFrontierZoomLevel(1);
          }
          return { y: efficientFrontierDomain.y };
        }
        return prev;
      });
    }
  }, [efficientFrontierDomain]);

  // Fetch eligible tickers (strict, for optimization) and universe tickers (relaxed, for Stock Universe chart)
  // Run on mount and when optimization tab is active with no data (retry after navigate back)
  const fetchEligibleAndUniverseTickers = useCallback(() => {
    const formatTickers = (tickers: any[], strictEligible: boolean): EligibleTicker[] => {
      if (!Array.isArray(tickers) || tickers.length === 0) return [];
      return tickers
        .map((t: any) => {
          const expectedReturn =
            typeof t.expected_return === "number"
              ? t.expected_return
              : typeof t.expectedReturn === "number"
                ? t.expectedReturn
                : 0;
          const volatility =
            typeof t.volatility === "number"
              ? t.volatility
              : typeof t.risk === "number"
                ? t.risk
                : 0;
          return {
            ticker: t.ticker || t.symbol,
            expected_return: expectedReturn,
            volatility,
            sector: t.sector || "Unknown",
            company_name: t.company_name || t.ticker || t.symbol,
          } as EligibleTicker;
        })
        .filter((t: EligibleTicker) => {
          const isETF =
            t.sector?.toLowerCase().includes("etf") ||
            t.company_name?.toLowerCase().includes("etf") ||
            t.company_name?.toLowerCase().includes("exchange traded fund") ||
            t.sector === "Diversified ETF" ||
            t.sector === "Technology ETF" ||
            t.sector === "Fixed Income ETF";
          const hasUnknownSector =
            !t.sector || t.sector.toLowerCase() === "unknown";
          if (!(typeof t.expected_return === "number" && typeof t.volatility === "number" && t.volatility > 0)) return false;
          if (strictEligible) {
            return !isETF && !hasUnknownSector;
          }
          // Universe display: only filter ETFs; allow unknown sectors and wider volatility
          return !isETF;
        });
    };

    setIsLoadingEligibleTickers(true);
    setError(null);

    const eligibleParams = new URLSearchParams({
      min_data_points: "12",
      filter_negative_returns: "false",
      per_page: "2500",
      page: "1",
      sort_by: "ticker",
    });
    const universeParams = new URLSearchParams({
      for_universe_display: "true",
      per_page: "3000",
      page: "1",
      sort_by: "ticker",
    });

    Promise.allSettled([
      fetch(API_ENDPOINTS.ELIGIBLE_TICKERS(eligibleParams.toString())).then(async (res) => {
        if (!res.ok) throw new Error(res.statusText);
        const data = await res.json();
        return formatTickers(data.eligible_tickers || [], true);
      }),
      fetch(API_ENDPOINTS.ELIGIBLE_TICKERS(universeParams.toString())).then(async (res) => {
        if (!res.ok) throw new Error(res.statusText);
        const data = await res.json();
        return formatTickers(data.eligible_tickers || [], false);
      }),
    ]).then(([eligibleResult, universeResult]) => {
      const eligible = eligibleResult.status === "fulfilled" ? eligibleResult.value : [];
      const universe = universeResult.status === "fulfilled" ? universeResult.value : [];
      if (eligible.length > 0) setEligibleTickers(eligible);
      if (universe.length > 0) setStockUniverseTickers(universe);
      if (eligible.length === 0 && universe.length === 0) {
        const err = eligibleResult.status === "rejected" ? eligibleResult.reason : universeResult.status === "rejected" ? universeResult.reason : null;
        console.error("Error fetching tickers:", err);
        setError("Failed to load chart data. Use Refresh to try again.");
      }
    }).finally(() => {
      setIsLoadingEligibleTickers(false);
    });
  }, []);

  useEffect(() => {
    fetchEligibleAndUniverseTickers();
  }, [fetchEligibleAndUniverseTickers]);

  // When user is on optimization tab and chart has no data (and not loading), retry fetch once (e.g. after navigating back)
  const hasAttemptedRefetch = useRef(false);
  useEffect(() => {
    if (
      activeTab !== "optimization" ||
      isLoadingEligibleTickers ||
      (eligibleTickersFiltered?.length ?? 0) > 0
    ) {
      if ((eligibleTickersFiltered?.length ?? 0) > 0) hasAttemptedRefetch.current = false;
      return;
    }
    if (hasAttemptedRefetch.current) return;
    hasAttemptedRefetch.current = true;
    const t = setTimeout(() => {
      fetchEligibleAndUniverseTickers();
    }, 300);
    return () => clearTimeout(t);
  }, [activeTab, isLoadingEligibleTickers, eligibleTickersFiltered?.length, fetchEligibleAndUniverseTickers]);

  // Run portfolio optimization using MVO endpoint (supports dual optimization)
  const runOptimization = async () => {
    setIsLoading(true);
    setError(null);
    setSuccessMessage(null);

    try {
      // Extract ticker symbols from current portfolio
      const tickers = currentPortfolio.map((stock) => stock.symbol);

      if (tickers.length < 2) {
        throw new Error("At least 2 tickers required for optimization");
      }

      // Quick backend health check before making the request
      try {
        const healthCheck = await fetch("/health", {
          signal: AbortSignal.timeout(5000),
        });
        if (!healthCheck.ok) {
          console.warn(
            "[PortfolioOptimization] Backend health check returned non-OK status:",
            healthCheck.status,
          );
        }
      } catch (healthError) {
        // Health check failed, but continue anyway - the actual request might work
        console.warn(
          "[PortfolioOptimization] Backend health check failed (continuing anyway):",
          healthError,
        );
      }

      // Validate risk profile
      if (!riskProfile || typeof riskProfile !== "string") {
        throw new Error(
          "Risk profile is required for optimization. Please select a risk profile.",
        );
      }

      // Prepare current portfolio weights for comparison
      const currentWeights: Record<string, number> = {};
      currentPortfolio.forEach((stock) => {
        currentWeights[stock.symbol] = stock.allocation / 100;
      });

      // Prepare request payload for triple optimization
      const requestPayload = {
        user_tickers: tickers,
        user_weights: currentWeights, // NEW: Actual weights
        risk_profile: riskProfile,
        optimization_type: "max_sharpe",
        max_eligible_tickers: 20,
        include_efficient_frontier: true,
        include_random_portfolios: true,
        num_frontier_points: 20,
        num_random_portfolios: 300,
        use_combined_strategy: true, // NEW: Enable combined strategy
        attempt_market_exploration: true, // NEW: Always attempt market exploration
      };

      console.log("[PortfolioOptimization] Starting optimization with:", {
        tickers,
        riskProfile,
        requestPayload,
      });

      // Always use market optimization: Optimize from eligible market tickers
      // Create an AbortController for timeout handling (60 seconds for optimization)
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 60000); // 60 second timeout

      let response: Response;
      try {
        response = await fetch("/api/v1/portfolio/optimization/triple", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(requestPayload),
          signal: controller.signal,
        });
        clearTimeout(timeoutId);
      } catch (fetchError: any) {
        clearTimeout(timeoutId);

        // Distinguish network errors from other fetch errors
        if (fetchError.name === "AbortError") {
          throw new Error(
            "Optimization request timed out after 60 seconds. This can happen with large portfolios. Please try again or select fewer tickers.",
          );
        }

        // Network errors (connection refused, CORS, etc.)
        if (
          fetchError.message === "Failed to fetch" ||
          fetchError.message.includes("NetworkError") ||
          fetchError.message.includes("network") ||
          fetchError.name === "TypeError"
        ) {
          throw new Error(
            "Cannot connect to the backend server. Please ensure:\n\n1. The backend server is running on port 8000\n2. Vite dev server is running and proxying requests\n3. Check your browser console for detailed error messages",
          );
        }

        // Re-throw other errors
        throw new Error(
          `Network request failed: ${fetchError.message || "Unknown error"}`,
        );
      }

      if (!response.ok) {
        // Try to parse error response
        let errorMessage = `Server error: ${response.status} ${response.statusText}`;

        try {
          const errorData = await response.json();
          errorMessage = errorData.detail || errorData.message || errorMessage;
        } catch (parseError) {
          // If JSON parsing fails, use status text
          const text = await response.text().catch(() => "");
          if (text) {
            errorMessage = `Server error (${response.status}): ${text.substring(0, 200)}`;
          }
        }

        // Provide helpful suggestions for specific error types
        const errorLower = errorMessage.toLowerCase();

        // Volatility constraint errors
        if (
          errorLower.includes("minimum volatility") ||
          errorLower.includes("target_volatility")
        ) {
          const minVolMatch = errorMessage.match(/(\d+\.?\d*)/);
          const minVol = minVolMatch ? parseFloat(minVolMatch[1]) : null;

          const suggestions: string[] = [];
          if (minVol !== null) {
            suggestions.push(
              `Your portfolio's minimum volatility (${(minVol * 100).toFixed(1)}%) exceeds the ${riskProfile} risk profile limit.`,
            );
          }

          suggestions.push("Suggestions:");
          suggestions.push(
            "1. Select a more aggressive risk profile that allows higher volatility",
          );
          suggestions.push(
            "2. Replace some high-volatility assets with lower-volatility alternatives",
          );
          suggestions.push(
            "3. Add more diversified assets to reduce overall portfolio risk",
          );
          suggestions.push(
            "4. Consider using 'min_variance' optimization instead of 'max_sharpe'",
          );

          throw new Error(`${errorMessage}\n\n${suggestions.join("\n")}`);
        }

        // Insufficient tickers
        if (errorLower.includes("at least") && errorLower.includes("ticker")) {
          throw new Error(
            errorLower.includes("price data")
              ? `${errorMessage}\n\nPrice history is missing for some of your holdings, and optimization needs at least 2 holdings with data. Try different holdings or press Refresh.`
              : `${errorMessage}\n\nPlease ensure you have selected at least 2 tickers for optimization.`,
          );
        }

        // Bad request errors
        if (response.status === 400) {
          throw new Error(
            `Invalid request: ${errorMessage}\n\nPlease check that all required fields are provided correctly.`,
          );
        }

        // Server errors
        if (response.status >= 500) {
          throw new Error(
            `Server error: ${errorMessage}\n\nThe backend encountered an error. Please try again or check server logs.`,
          );
        }

        // Other API errors
        throw new Error(`API error (${response.status}): ${errorMessage}`);
      }

      // Parse response JSON with error handling
      let tripleData: TripleOptimizationResponse;
      try {
        tripleData = await response.json();
      } catch (parseError: any) {
        throw new Error(
          `Failed to parse server response. The server may have returned invalid data. Error: ${parseError.message || "Unknown parsing error"}`,
        );
      }

      // Validate response structure
      if (
        !tripleData ||
        !tripleData.current_portfolio ||
        !tripleData.weights_optimized_portfolio
      ) {
        throw new Error(
          "Server returned incomplete data. Expected triple optimization response with current_portfolio and weights_optimized_portfolio.",
        );
      }

      // Debug logging
      const currentTickers = tripleData.current_portfolio?.tickers || [];
      const weightsTickers =
        tripleData.weights_optimized_portfolio?.optimized_portfolio?.tickers ||
        [];
      const marketTickers =
        tripleData.market_optimized_portfolio?.optimized_portfolio?.tickers ||
        [];

      console.log("[PortfolioOptimization] Triple optimization results:", {
        current_tickers: currentTickers,
        weights_tickers: weightsTickers,
        market_tickers: marketTickers,
        current_metrics: tripleData.current_portfolio?.metrics,
        weights_metrics:
          tripleData.weights_optimized_portfolio?.optimized_portfolio?.metrics,
        market_metrics:
          tripleData.market_optimized_portfolio?.optimized_portfolio?.metrics,
        comparison: tripleData.comparison,
        recommendation: tripleData.optimization_metadata?.recommendation,
      });

      // Store optimization results
      setTripleOptimizationResults(tripleData);
      setSelectedPortfolio(null); // Reset selection
      setActiveTab("analysis"); // Auto-advance to Analysis so user sees results and can Continue to Recommendations

      // Set market-optimized as primary MVO result (for backward compatibility with existing chart code)
      // If market optimization failed, use weights-optimized
      const primaryMvoResult =
        tripleData.market_optimized_portfolio ||
        tripleData.weights_optimized_portfolio;
      setMvoResults(primaryMvoResult);

      // Use recommended portfolio for allocations display (or market if available)
      const data =
        tripleData.market_optimized_portfolio ||
        tripleData.weights_optimized_portfolio;

      // Convert optimized portfolio to allocations format
      const optimizedAllocations: PortfolioAllocation[] = [];
      const optPortfolio = data.optimized_portfolio;

      optPortfolio.tickers.forEach((ticker, index) => {
        const weight = optPortfolio.weights[ticker] || 0;
        if (weight > 0.001) {
          const originalStock = currentPortfolio.find(
            (s) => s.symbol === ticker,
          );
          optimizedAllocations.push({
            symbol: ticker,
            allocation: Math.round(weight * 100 * 10) / 10,
            name: originalStock?.name,
            assetType: originalStock?.assetType || "stock",
          });
        }
      });

      setOptimizedPortfolio(optimizedAllocations);

      // Set efficient frontier - Use market-optimized portfolio's frontier if available, otherwise weights-optimized
      const frontierData =
        tripleData.market_optimized_portfolio ||
        tripleData.weights_optimized_portfolio;
      if (
        frontierData?.efficient_frontier &&
        frontierData.efficient_frontier.length > 0
      ) {
        setEfficientFrontier(
          frontierData.efficient_frontier.map((point: any) => ({
            risk: point.risk,
            return: point.return,
            weights: point.weights_list || [],
            sharpe_ratio: point.sharpe_ratio,
            type: "frontier" as const,
          })),
        );
      }

      // Set inefficient frontier (from market-optimized if available)
      if (
        frontierData?.inefficient_frontier &&
        frontierData.inefficient_frontier.length > 0
      ) {
        setInefficientFrontier(
          frontierData.inefficient_frontier.map((point: any) => ({
            risk: point.risk,
            return: point.return,
            weights: point.weights_list || [],
            sharpe_ratio: point.sharpe_ratio,
            type: "inefficient_frontier" as const,
          })),
        );
      } else {
        setInefficientFrontier([]);
      }

      // Set random portfolios (from market-optimized if available)
      if (
        frontierData?.random_portfolios &&
        frontierData.random_portfolios.length > 0
      ) {
        setRandomPortfolios(
          frontierData.random_portfolios.map((point: any) => ({
            risk: point.risk,
            return: point.return,
            weights: point.weights_list || [],
            sharpe_ratio: point.sharpe_ratio,
            type: "random" as const,
          })),
        );
      }

      setSuccessMessage("Portfolio optimization completed successfully!");

      // Auto-switch to Analysis tab after optimization
      setTimeout(() => {
        setActiveTab("analysis");
      }, 500);
    } catch (err: any) {
      console.error("[PortfolioOptimization] Optimization error:", err);

      // Handle different error types with appropriate messages
      let errorMessage =
        "Failed to run portfolio optimization. Please try again.";

      if (err instanceof Error) {
        // Use the error message we created with detailed information
        errorMessage = err.message;
      } else if (typeof err === "string") {
        errorMessage = err;
      } else if (err?.message) {
        errorMessage = err.message;
      } else {
        // Fallback for unknown error types
        errorMessage = `Unexpected error: ${JSON.stringify(err).substring(0, 200)}`;
      }

      setError(errorMessage);
      toast.error(errorMessage);
    } finally {
      setIsLoading(false);
    }
  };

  // Get risk profile display name
  const getRiskProfileDisplay = () => {
    const profileMap: Record<string, string> = {
      "very-conservative": "Very Conservative",
      conservative: "Conservative",
      moderate: "Moderate",
      aggressive: "Aggressive",
      "very-aggressive": "Very Aggressive",
    };
    return profileMap[riskProfile] || "Moderate";
  };

  const handleOptimizationContinue = useCallback(() => {
    const optimized =
      selectedPortfolio === "market"
        ? tripleOptimizationResults?.market_optimized_portfolio
        : selectedPortfolio === "weights"
          ? tripleOptimizationResults?.weights_optimized_portfolio
          : null;
    const own = tripleOptimizationResults?.current_portfolio?.metrics;
    const portfolioData: SelectedPortfolioData = optimized
      ? {
          source: selectedPortfolio,
          tickers: optimized.optimized_portfolio.tickers,
          weights: optimized.optimized_portfolio.weights,
          metrics: optimized.optimized_portfolio.metrics,
        }
      : {
          source: "current",
          tickers: currentPortfolio.map((s) => s.symbol),
          weights: Object.fromEntries(
            currentPortfolio.map((s) => [s.symbol, s.allocation / 100]),
          ),
          metrics:
            own ??
            (currentMetrics && {
              expected_return: currentMetrics.expectedReturn,
              compound_return: currentMetrics.compoundReturn,
              risk: currentMetrics.risk,
              sharpe_ratio: currentMetrics.sharpeRatio,
            }),
        };
    if (onPortfolioSelection) {
      onPortfolioSelection(portfolioData);
    }
    if (activeTab === "overview") {
      setActiveTab("optimization");
    } else if (activeTab === "optimization") {
      setActiveTab("analysis");
    } else if (activeTab === "analysis") {
      setActiveTab("recommendations");
    } else if (activeTab === "recommendations") {
      onNext();
    }
  }, [
    selectedPortfolio,
    tripleOptimizationResults,
    currentPortfolio,
    currentMetrics,
    onPortfolioSelection,
    activeTab,
    onNext,
  ]);

  const optimizationContinueDisabled =
    !currentPortfolio ||
    currentPortfolio.length < 3 ||
    (activeTab === "optimization" &&
      !mvoResults &&
      !tripleOptimizationResults) ||
    (activeTab === "analysis" && !selectedPortfolio);

  return (
    <LandscapeHint storageKey="portfolio-optimization-landscape-hint">
    <div>
      <Card className="shadow-sm border-t-2 border-t-primary/30">
        <StepCardHeader
          icon={<StepHeaderIcon icon={BarChart3} size="md" />}
          title="Portfolio Optimization"
          subtitle={`Optimize your ${formatSEK(capital || 0)} portfolio for better risk-return balance`}
          metadata={
            <>
              <Shield className="h-4 w-4 text-muted-foreground" />
              <span className="text-sm text-muted-foreground">
                Risk Profile: {getRiskProfileDisplay()}
              </span>
            </>
          }
        />

        <CardContent className="space-y-4">
          <Tabs
            value={activeTab}
            onValueChange={(value) => {
              // Prevent manual switching if conditions aren't met
              if (
                value === "analysis" &&
                !mvoResults &&
                !tripleOptimizationResults
              )
                return;
              if (
                value === "recommendations" &&
                ((!mvoResults && !tripleOptimizationResults) ||
                  !selectedPortfolio)
              )
                return;
              setActiveTab(value as any);
            }}
          >
            <TabsList className="grid w-full grid-cols-2 sm:grid-cols-4 gap-1">
              <TabsTrigger value="overview" className="flex items-center gap-2">
                <Info className="h-4 w-4" />
                Overview
              </TabsTrigger>
              <TabsTrigger
                value="optimization"
                className="flex items-center gap-2"
              >
                <Target className="h-4 w-4" />
                Optimization
              </TabsTrigger>
              <TabsTrigger
                value="analysis"
                className="flex items-center gap-2"
                disabled={!mvoResults && !tripleOptimizationResults}
              >
                <LineChart className="h-4 w-4" />
                Analysis
              </TabsTrigger>
              <TabsTrigger
                value="recommendations"
                className="flex items-center gap-2"
                disabled={
                  (!mvoResults && !tripleOptimizationResults) ||
                  !selectedPortfolio
                }
              >
                <Lightbulb className="h-4 w-4" />
                Recommendations
              </TabsTrigger>
            </TabsList>

            {/* Overview Tab */}
            <TabsContent value="overview" className="space-y-4">
              <div className="bg-muted rounded-lg p-3 border border-border">
                <div className="flex items-center gap-2 mb-1">
                  <Lightbulb className="h-4 w-4 text-info" />
                  <h3 className="text-base font-semibold text-foreground">
                    Portfolio Optimization
                  </h3>
                </div>
                <p className="text-xs text-info">
                  Advanced algorithms analyze your portfolio to find the optimal
                  balance between risk and return using modern portfolio theory.
                </p>
              </div>

              {/* Current Portfolio Summary - hidden when Analysis tab is active OR when efficient frontier data exists after Optimize.
                  Visibility depends on efficientFrontier state being set from API (triple response market/weights efficient_frontier).
                  If this section does not disappear after running Optimize, the API may not be returning efficient_frontier, or it may be empty. */}
              {activeTab !== "analysis" && efficientFrontier.length === 0 && (
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-base">
                      Current Portfolio Summary
                    </CardTitle>
                    <p className="text-xs text-muted-foreground mt-1">
                      {currentPortfolio?.length || 0} assets selected
                    </p>
                  </CardHeader>
                  <CardContent className="space-y-3 pt-0">
                    {currentPortfolio && currentPortfolio.length > 0 ? (
                      <div className="grid grid-cols-1 gap-2">
                        {currentPortfolio.map((stock, index) => (
                          <div
                            key={stock.symbol}
                            className="flex items-center justify-between p-2.5 border rounded-lg bg-muted/30"
                          >
                            <div className="flex items-center gap-2.5">
                              <div className="w-7 h-7 bg-info/15 rounded-full flex items-center justify-center flex-shrink-0">
                                <span className="text-xs font-medium text-info">
                                  {index + 1}
                                </span>
                              </div>
                              <div className="min-w-0">
                                <div className="font-medium text-sm">
                                  {stock.symbol}
                                </div>
                                <div className="text-xs text-muted-foreground truncate">
                                  {stock.name || "Stock"}
                                </div>
                              </div>
                            </div>
                            <div className="text-right flex-shrink-0">
                              <div className="font-semibold text-sm">
                                {stock.allocation}%
                              </div>
                              <div className="text-xs text-muted-foreground">
                                {formatSEK(capital ? (stock.allocation / 100) * capital : 0)}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-center py-6 text-muted-foreground">
                        <Info className="h-8 w-8 mx-auto mb-2 opacity-50" />
                        <p>No portfolio selected</p>
                      </div>
                    )}

                    {currentMetrics && (
                      <div className="grid grid-cols-3 gap-3 mt-4 pt-4 border-t border-border/50">
                        <div className="text-center p-3 bg-muted rounded-lg border border-border">
                          <YearlyReturn
                            compound={currentMetrics.compoundReturn}
                            average={currentMetrics.expectedReturn}
                            className="text-xl"
                          />
                          <div className="text-xs text-muted-foreground mt-0.5">
                            Yearly return (compound)
                          </div>
                        </div>
                        <div className="text-center p-3 bg-muted rounded-lg border border-border">
                          <div className="text-xl font-bold text-warning">
                            {formatPct(currentMetrics.risk)}
                          </div>
                          <div className="text-xs text-warning mt-0.5">
                            Risk Level
                          </div>
                        </div>
                        <div className="text-center p-3 bg-muted rounded-lg border border-border">
                          <div className="text-xl font-bold text-series-market">
                            {currentMetrics.diversificationScore.toFixed(0)}%
                          </div>
                          <div className="text-xs text-series-market mt-0.5">
                            Diversification
                          </div>
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>
              )}
            </TabsContent>

            {metricsError && (
              <ErrorWithRetry
                testId="metrics-error"
                message={metricsError}
                onRetry={retryMetrics}
              />
            )}

            {/* Optimization Tab */}
            <TabsContent value="optimization" className="space-y-6">
              <div
                className="space-y-6"
                style={{
                  background: chartTheme.canvas,
                  padding: layoutConstants.spacing.cardPadding,
                  borderRadius: layoutConstants.radius,
                }}
              >
                {(() => {
                  const currentSharpe =
                    tripleOptimizationResults?.current_portfolio?.metrics
                      ?.sharpe_ratio;
                  const optimalSharpe =
                    mvoResults?.optimized_portfolio?.metrics?.sharpe_ratio;
                  // A share of the best ratio only has a meaning when both are positive
                  const efficiencyPct =
                    optimalSharpe > 0 && currentSharpe > 0
                      ? Math.round((currentSharpe / optimalSharpe) * 100)
                      : null;
                  const hasOptimization = efficientFrontier.length > 0;
                  return (
                    (efficiencyPct != null && hasOptimization) ||
                    (!hasOptimization &&
                      currentPortfolio &&
                      Array.isArray(currentPortfolio) &&
                      currentPortfolio.length >= 2) ? (
                      <Alert
                        className="mb-4 border-primary/30 bg-primary/5"
                        style={{ borderColor: chartTheme.border }}
                      >
                        <CheckCircle
                          className="h-4 w-4"
                          style={{ color: chartTheme.text.primary }}
                        />
                        <AlertDescription>
                          {efficiencyPct != null && hasOptimization ? (
                            <>
                              Your portfolio has a Sharpe ratio that is{" "}
                              <strong>{efficiencyPct}%</strong> of the optimized
                              one.
                            </>
                          ) : (
                            <>
                              You can improve your portfolio with one click
                              below.
                            </>
                          )}
                        </AlertDescription>
                      </Alert>
                    ) : null
                  );
                })()}
                <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                  <div>
                    <h3
                      className="text-lg font-semibold mb-1"
                      style={{ color: chartTheme.text.primary }}
                    >
                      Portfolio Optimization
                    </h3>
                    <p
                      className="text-sm"
                      style={{ color: chartTheme.text.secondary }}
                    >
                      View all eligible tickers and your current portfolio on
                      the risk-return graph
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => fetchEligibleAndUniverseTickers()}
                    disabled={isLoadingEligibleTickers}
                    style={{
                      borderColor: chartTheme.border,
                      color: chartTheme.text.primary,
                    }}
                  >
                    {isLoadingEligibleTickers ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Refreshing
                      </>
                    ) : (
                      <>
                        <RefreshCw className="mr-2 h-4 w-4" /> Refresh
                      </>
                    )}
                  </Button>
                </div>

                {/* 2D Risk-Return Graph */}
                <ChartPanel
                  title="Stock Universe"
                  description="Drag to zoom • Use buttons to navigate"
                  actions={
                    <>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={zoomInEligibleTickers}
                          className="h-7 w-7 p-0"
                          title="Zoom in (button)"
                          disabled={eligibleTickersZoomLevel >= 10}
                        >
                          <ZoomIn className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={zoomOutEligibleTickers}
                          className="h-7 w-7 p-0"
                          title="Zoom out (button)"
                          disabled={eligibleTickersZoomLevel <= 0.333}
                        >
                          <ZoomOut className="h-3.5 w-3.5" />
                        </Button>
                        {(eligibleTickersZoomLevel !== 1 ||
                          eligibleTickersCurrentDomain) && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={
                              eligibleTickersCurrentDomain
                                ? resetEligibleTickersBoxZoom
                                : resetEligibleTickersZoom
                            }
                            className="h-7 px-2 text-xs"
                            title="Reset zoom"
                          >
                            <RotateCcw className="h-3.5 w-3.5 mr-1" />
                            Reset
                          </Button>
                        )}
                        {eligibleTickersZoomHistory.length > 0 && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={zoomBackEligibleTickers}
                            className="h-7 px-2 text-xs"
                            title="Zoom back"
                          >
                            <ArrowLeft className="h-3.5 w-3.5 mr-1" />
                            Back
                          </Button>
                        )}
                      </>
                  }
                  toolbar={
                    <ChartLegend
                      ariaLabel="Stock Universe legend"
                      items={[
                        { key: "eligible", label: "Eligible Tickers", color: "hsl(var(--muted-foreground))" },
                        ...(portfolioTickersDataForScatter.length > 0
                          ? [{ key: "portfolio", label: "Your Portfolio", color: portfolioIdentity.current.color }]
                          : []),
                      ]}
                    />
                  }
                >
                  <div className="h-[500px] min-h-[500px]">
                    {isLoadingEligibleTickers ? (
                      <div className="flex h-full w-full flex-col gap-4 p-4">
                        <Skeleton className="h-full min-h-[400px] w-full rounded-lg" />
                        <div className="flex gap-2 justify-end">
                          <Skeleton className="h-9 w-24" />
                          <Skeleton className="h-9 w-24" />
                        </div>
                      </div>
                    ) : eligibleTickersFiltered &&
                      Array.isArray(eligibleTickersFiltered) &&
                      eligibleTickersFiltered.length > 0 ? (
                      <ResponsiveContainer width="100%" height="100%">
                        <ScatterChart
                          margin={{ top: 16, right: 24, bottom: 52, left: 44 }}
                          onMouseDown={handleEligibleTickersMouseDown}
                          onMouseMove={handleEligibleTickersMouseMove}
                          onMouseUp={handleEligibleTickersMouseUp}
                          onMouseLeave={() => {
                            if (isEligibleTickersSelecting) {
                              setIsEligibleTickersSelecting(false);
                              setEligibleTickersSelectionBox(null);
                              setEligibleTickersSelectionBoxData(null);
                            }
                          }}
                        >
                          <CartesianGrid
                            strokeDasharray="3 4"
                            stroke={chartTheme.grid}
                          />
                          <XAxis
                            type="number"
                            dataKey="volatility"
                            name="Risk"
                            tickFormatter={(value) =>
                              `${(value * 100).toFixed(1)}%`
                            }
                            axisLine={{ stroke: chartTheme.axes.line }}
                            tickLine={{ stroke: "transparent" }}
                            tick={{
                              fill: chartTheme.axes.tick,
                              fontSize: 12,
                              fontWeight: 500,
                            }}
                            domain={
                              eligibleTickersCurrentDomain?.x ||
                              effectiveEligibleTickersDomain?.x ||
                              eligibleTickersDomain?.x || [0, "dataMax"]
                            }
                            allowDataOverflow={true}
                            label={{
                              value: "Risk",
                              position: "insideBottom",
                              offset: -6,
                              style: {
                                fill: chartTheme.axes.label,
                                fontWeight: 500,
                              },
                            }}
                          />
                          <YAxis
                            type="number"
                            dataKey="expected_return"
                            name="Return"
                            tickFormatter={(value) => `${(value * 100).toFixed(1)}%`}
                            axisLine={{ stroke: chartTheme.axes.line }}
                            tickLine={{ stroke: "transparent" }}
                            tick={{
                              fill: chartTheme.axes.tick,
                              fontSize: 12,
                              fontWeight: 500,
                            }}
                            allowDecimals={true}
                            allowDataOverflow={true}
                            domain={
                              eligibleTickersCurrentDomain?.y
                                ? eligibleTickersCurrentDomain.y
                                : effectiveEligibleTickersDomain?.y
                                  ? effectiveEligibleTickersDomain.y
                                  : eligibleTickersDomain?.y
                                    ? eligibleTickersDomain.y
                                    : ["dataMin", "dataMax"]
                            }
                            label={{
                              value: "Return",
                              angle: -90,
                              position: "insideLeft",
                              style: {
                                fill: chartTheme.axes.label,
                                fontWeight: 500,
                              },
                            }}
                          />
                          <RechartsTooltip
                            {...getRechartsTooltipProps(theme)}
                            {...(isEligibleTickersSelecting ? { cursor: false } : {})}
                            content={({
                              active,
                              payload,
                            }: TooltipProps<ValueType, NameType>) => {
                              if (isEligibleTickersSelecting) return null;
                              if (
                                active &&
                                payload &&
                                payload.length &&
                                payload[0]?.payload
                              ) {
                                const data = payload[0]
                                  .payload as EligibleTicker & {
                                  isSelected?: boolean;
                                };
                                if (!data.ticker) return null;
                                return (
                                  <div className="space-y-0.5">
                                    <p className="font-semibold text-xs truncate" style={{ color: chartTheme.text.primary }}>
                                      {data.ticker}
                                    </p>
                                    {data.company_name && (
                                      <p className="truncate opacity-80" style={{ color: chartTheme.text.secondary }}>
                                        {data.company_name}
                                      </p>
                                    )}
                                    <p className="text-[10px]" style={{ color: chartTheme.text.primary }}>
                                      Return {formatPercent(data.expected_return)} · Risk {formatPercent(data.volatility)}
                                    </p>
                                    {data.sector && (
                                      <p className="text-[10px] opacity-75" style={{ color: chartTheme.text.secondary }}>
                                        {data.sector}
                                      </p>
                                    )}
                                    {data.isSelected && (
                                      <p className="text-[10px] font-medium" style={{ color: "hsl(var(--info))" }}>✓ In portfolio</p>
                                    )}
                                  </div>
                                );
                              }
                              return null;
                            }}
                          />
                          {/* All eligible tickers (gray dots); overlapping allowed */}
                          <Scatter
                            name="Eligible Tickers"
                            data={eligibleTickersFiltered}
                            fill="hsl(var(--muted-foreground))"
                            fillOpacity={0.6}
                            shape={(props) => {
                              const radius = 3;
                              return (
                                <circle
                                  cx={props.cx}
                                  cy={props.cy}
                                  r={radius}
                                  fill="hsl(var(--muted-foreground))"
                                  fillOpacity={0.5}
                                  stroke="hsl(var(--muted-foreground))"
                                  strokeOpacity={0.6}
                                  strokeWidth={1}
                                />
                              );
                            }}
                          />

                          {/* Selected portfolio tickers (highlighted with different colors per ticker) */}
                          {portfolioTickersDataForScatter.length > 0 && (
                            <Scatter
                              name="Your Portfolio"
                              data={portfolioTickersDataForScatter}
                              fill="hsl(var(--info))"
                              fillOpacity={0.85}
                              shape={(props) => {
                                // Color palette for portfolio tickers - distinct vibrant colors
                                const colorPalette = categorical.map((c) => ({ fill: c, stroke: c }));
                                const dataIndex = props.index ?? 0;
                                const colors =
                                  colorPalette[dataIndex % colorPalette.length];
                                // Match eligible ticker size (radius 3) for consistent visual scaling
                                const radius = 3;
                                return (
                                  <circle
                                    cx={props.cx}
                                    cy={props.cy}
                                    r={radius}
                                    fill={colors.fill}
                                    fillOpacity={1.0}
                                    stroke={colors.stroke}
                                    strokeOpacity={1}
                                    strokeWidth={1.5}
                                  />
                                );
                              }}
                            />
                          )}

                          {/* Box Zoom Selection Area - Standard Recharts ReferenceArea */}
                          {eligibleTickersSelectionBoxData && (
                            <ReferenceArea
                              x1={Math.min(
                                eligibleTickersSelectionBoxData.start.x,
                                eligibleTickersSelectionBoxData.end.x,
                              )}
                              x2={Math.max(
                                eligibleTickersSelectionBoxData.start.x,
                                eligibleTickersSelectionBoxData.end.x,
                              )}
                              y1={Math.min(
                                eligibleTickersSelectionBoxData.start.y,
                                eligibleTickersSelectionBoxData.end.y,
                              )}
                              y2={Math.max(
                                eligibleTickersSelectionBoxData.start.y,
                                eligibleTickersSelectionBoxData.end.y,
                              )}
                              stroke="hsl(var(--info))"
                              strokeOpacity={0.6}
                              fill="hsl(var(--info))"
                              fillOpacity={0.15}
                              strokeWidth={2}
                              strokeDasharray="5 5"
                            />
                          )}
                        </ScatterChart>
                      </ResponsiveContainer>
                    ) : (
                      <div
                        className="flex h-full flex-col items-center justify-center gap-4 p-6 text-sm"
                        style={{ color: chartTheme.text.secondary }}
                      >
                        <div className="text-center">
                          <BarChart3 className="h-12 w-12 mx-auto mb-4 opacity-50" />
                          <p className="font-medium">No chart data</p>
                          <p className="mt-1 text-xs max-w-sm">
                            {error || "Data may still be loading or the request failed."}
                          </p>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => { hasAttemptedRefetch.current = false; fetchEligibleAndUniverseTickers(); }}
                        >
                          <RefreshCw className="mr-2 h-4 w-4" />
                          Refresh chart
                        </Button>
                      </div>
                    )}
                  </div>

                  {/* Legend and Optimize Button - hidden after successful optimization */}
                  {efficientFrontier.length === 0 && (
                    <div className="px-2 pt-4 space-y-4">
                      {/* Why run Optimize and what to expect (collapsible) */}
                      <Collapsible className="group rounded-lg border border-border bg-muted/30">
                        <CollapsibleTrigger className="flex w-full items-center justify-between px-3 py-2 text-left hover:bg-muted/50 rounded-lg">
                          <span className="text-sm font-medium text-foreground">
                            Why run Optimize? / What to expect
                          </span>
                          <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200 group-data-[state=open]:rotate-180" />
                        </CollapsibleTrigger>
                        <CollapsibleContent>
                          <div className="px-3 pb-3 space-y-2">
                            <p className="text-xs text-muted-foreground">
                              Finds weights (or a market portfolio) for better
                              risk-adjusted return using your risk profile and
                              the efficient frontier.
                            </p>
                            <p className="text-xs text-muted-foreground">
                              Runs in a few seconds, then opens the Analysis tab
                              to compare your portfolio with optimized options
                              and apply or explore.
                            </p>
                          </div>
                        </CollapsibleContent>
                      </Collapsible>
                      {/* Info: Always optimizes from market tickers */}
                      <div className="flex items-center justify-center gap-2 p-3 bg-info/10 rounded-lg border border-info/30">
                        <Info className="h-4 w-4 text-info" />
                        <span className="text-sm text-info">
                          Optimizes portfolio from eligible market tickers
                          matching your risk profile
                        </span>
                      </div>

                      <div className="flex justify-center pt-2">
                        <Button
                          onClick={runOptimization}
                          disabled={
                            isLoading ||
                            !currentPortfolio ||
                            !Array.isArray(currentPortfolio) ||
                            currentPortfolio.length < 2
                          }
                          size="lg"
                          className="flex items-center gap-2"
                        >
                          {isLoading ? (
                            <>
                              <Loader2 className="h-4 w-4 animate-spin" />
                              Optimizing...
                            </>
                          ) : (
                            <>
                              <Zap className="h-4 w-4" />
                              Optimize
                            </>
                          )}
                        </Button>
                      </div>

                      {(!currentPortfolio || currentPortfolio.length < 2) && (
                        <p
                          className="text-sm text-center"
                          style={{ color: chartTheme.text.secondary }}
                        >
                          Select at least 2 stocks to enable optimization
                        </p>
                      )}

                      {error && (
                        <Alert variant="destructive" className="mt-4">
                          <AlertTriangle className="h-4 w-4" />
                          <AlertDescription>{error}</AlertDescription>
                        </Alert>
                      )}

                      {successMessage && (
                        <Alert className="bg-gain/10 border-gain/30 text-gain mt-4">
                          <CheckCircle className="h-4 w-4" />
                          <AlertDescription>{successMessage}</AlertDescription>
                        </Alert>
                      )}
                    </div>
                  )}
                </ChartPanel>
              </div>
            </TabsContent>

            {/* Analysis Tab */}
            <TabsContent value="analysis" className="space-y-6">
              <div
                className="space-y-6"
                style={{
                  background: chartTheme.canvas,
                  padding: layoutConstants.spacing.cardPadding,
                  borderRadius: layoutConstants.radius,
                }}
              >
                <div>
                  <h3
                    className="text-lg font-semibold mb-1"
                    style={{ color: chartTheme.text.primary }}
                  >
                    Portfolio Analysis
                  </h3>
                  <p
                    className="text-sm"
                    style={{ color: chartTheme.text.secondary }}
                  >
                    Efficient frontier visualization with risk-return
                    optimization results
                  </p>
                </div>

                {/* How the market portfolio was arrived at. Its shares are
                    picked because they did best over the months measured, and
                    the figures are then shown for those same months, so they
                    flatter the choice. The wording comes from the backend so
                    the page and the figures cannot drift apart. */}
                {tripleOptimizationResults?.market_optimized_portfolio
                  ?.optimized_portfolio?.caution && (
                  <Alert data-testid="market-portfolio-caution">
                    <Info className="h-4 w-4" />
                    <AlertDescription>
                      <span className="font-medium">
                        {tripleOptimizationResults.optimization_metadata
                          ?.recommendation === "market"
                          ? "About the portfolio suggested here: "
                          : "About the market portfolio: "}
                      </span>
                      {
                        tripleOptimizationResults.market_optimized_portfolio
                          .optimized_portfolio.caution
                      }
                      {tripleOptimizationResults.optimization_metadata
                        ?.comparedOverSharedMonths &&
                        tripleOptimizationResults.optimization_metadata
                          ?.sharedMonths ? (
                        <>
                          {" "}
                          The three portfolios are compared over the{" "}
                          {
                            tripleOptimizationResults.optimization_metadata
                              .sharedMonths
                          }{" "}
                          months they all share.
                        </>
                      ) : null}
                    </AlertDescription>
                  </Alert>
                )}

                <ChartPanel
                  title="Efficient Frontier"
                  description="Drag to zoom • Click legend to toggle series"
                  actions={
                    <>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={zoomInEfficientFrontier}
                          className="h-7 w-7 p-0"
                          title="Zoom in (button)"
                          disabled={efficientFrontierZoomLevel >= 10}
                        >
                          <ZoomIn className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            if (efficientFrontierCurrentDomain) {
                              resetEfficientFrontierBoxZoom();
                            } else {
                              zoomOutEfficientFrontier();
                            }
                          }}
                          className="h-7 w-7 p-0"
                          title="Zoom out (button)"
                          disabled={
                            efficientFrontierZoomLevel <= 1 &&
                            !efficientFrontierCurrentDomain
                          }
                        >
                          <ZoomOut className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={
                            efficientFrontierCurrentDomain
                              ? resetEfficientFrontierBoxZoom
                              : resetEfficientFrontierZoom
                          }
                          className="h-7 px-2 text-xs"
                          title="Reset zoom"
                          disabled={
                            efficientFrontierZoomLevel <= 1 &&
                            !efficientFrontierCurrentDomain
                          }
                        >
                          <RotateCcw className="h-3.5 w-3.5 mr-1" />
                          Reset
                        </Button>
                      </>
                  }
                  toolbar={
                    <ChartLegend
                      ariaLabel="Efficient frontier series"
                      items={[
                          { key: "randomPortfolios", label: "Random", color: "hsl(var(--chart-grid))", shape: "circle", active: visibleSeries.randomPortfolios, onToggle: () => toggleSeriesVisibility("randomPortfolios") },
                          { key: "efficientFrontier", label: "Efficient", color: "hsl(var(--muted-foreground))", shape: "line", active: visibleSeries.efficientFrontier, onToggle: () => toggleSeriesVisibility("efficientFrontier") },
                          { key: "inefficientFrontier", label: "Inefficient", color: "hsl(var(--muted-foreground))", shape: "dashed", active: visibleSeries.inefficientFrontier, onToggle: () => toggleSeriesVisibility("inefficientFrontier") },
                          { key: "cml", label: "CML", color: "hsl(var(--warning))", shape: "dotted", active: visibleSeries.cml, onToggle: () => toggleSeriesVisibility("cml") },
                          { key: "currentPortfolio", label: "Current", color: portfolioColors.current, shape: "circle", active: visibleSeries.currentPortfolio, onToggle: () => toggleSeriesVisibility("currentPortfolio") },
                          { key: "weightsOptimized", label: "Weights", color: portfolioColors.weightsOptimized, shape: "diamond", active: visibleSeries.weightsOptimized, onToggle: () => toggleSeriesVisibility("weightsOptimized") },
                          { key: "marketOptimized", label: "Market", color: portfolioColors.marketOptimized, shape: "star", active: visibleSeries.marketOptimized, onToggle: () => toggleSeriesVisibility("marketOptimized") },
                        ]}
                    />
                  }
                >

                  {/* Risk Profile Zone Helper - Outside chart container */}
                  {mvoResults &&
                    (efficientFrontier.length > 0 ||
                      randomPortfolios.length > 0) &&
                    (() => {
                      const maxRisk = maxRiskFor(riskProfile);

                      return (
                        <div
                          className="mb-3 rounded-lg p-3 border"
                          style={{
                            background: "hsl(var(--info) / 0.12)",
                            borderColor: "hsl(var(--info) / 0.12)",
                          }}
                        >
                          <div className="flex items-center gap-2 mb-1">
                            <Shield
                              className="h-4 w-4"
                              style={{ color: "hsl(var(--info))" }}
                            />
                            <span
                              className="text-sm font-medium"
                              style={{ color: "hsl(var(--info))" }}
                            >
                              Optimized for {getRiskProfileDisplay()}{" "}
                              investors
                            </span>
                          </div>
                          <p className="text-xs" style={{ color: "hsl(var(--info))" }}>
                            Risk profile constraint: Maximum risk{" "}
                            {(maxRisk * 100).toFixed(0)}% | Optimized portfolio:{" "}
                            {formatPct(mvoResults.optimized_portfolio.metrics.risk)}
                            {mvoResults.optimized_portfolio.metrics.risk > maxRisk &&
                              ". This is above the limit. The optimizer searches in the months that all its candidates share, and accepts a somewhat higher risk when nothing stays below the limit. The figure here covers all months of the holdings it chose."}
                          </p>
                        </div>
                      );
                    })()}

                  <div className="h-[500px] min-h-[500px]">
                    {mvoResults &&
                    (efficientFrontier.length > 0 ||
                      randomPortfolios.length > 0) ? (
                      <ResponsiveContainer width="100%" height="100%">
                        <ComposedChart
                          margin={{ top: 16, right: 24, bottom: 52, left: 48 }}
                          onMouseDown={(e: any) => {
                            // Use activeCoordinate if available (when hovering over data), otherwise use chartX/chartY
                            if (e?.activeCoordinate) {
                              handleEfficientFrontierMouseDown(e);
                            } else if (
                              e?.chartX !== undefined &&
                              e?.chartY !== undefined
                            ) {
                              handleEfficientFrontierMouseDown(e);
                            }
                          }}
                          onMouseMove={(e: any) => {
                            if (isEfficientFrontierSelecting) {
                              handleEfficientFrontierMouseMove(e);
                            }
                          }}
                          onMouseUp={(e: any) => {
                            handleEfficientFrontierMouseUp(e);
                          }}
                          onMouseLeave={() => {
                            if (isEfficientFrontierSelecting) {
                              setIsEfficientFrontierSelecting(false);
                              setEfficientFrontierSelectionBox(null);
                              setEfficientFrontierSelectionBoxData(null);
                            }
                          }}
                        >
                          <CartesianGrid
                            strokeDasharray="3 4"
                            stroke={chartTheme.grid}
                          />
                          <XAxis
                            type="number"
                            dataKey="risk"
                            name="Risk"
                            tickFormatter={(value) =>
                              `${(value * 100).toFixed(1)}%`
                            }
                            axisLine={{ stroke: chartTheme.axes.line }}
                            tickLine={{ stroke: "transparent" }}
                            tick={{
                              fill: chartTheme.axes.tick,
                              fontSize: 12,
                              fontWeight: 500,
                            }}
                            domain={
                              efficientFrontierCurrentDomain?.x
                                ? efficientFrontierCurrentDomain.x
                                : efficientFrontierDomain &&
                                    efficientFrontierOriginalDomain?.y &&
                                    efficientFrontierZoomLevel > 1
                                  ? [
                                      efficientFrontierDomain.x[0] +
                                        ((efficientFrontierDomain.x[1] -
                                          efficientFrontierDomain.x[0]) *
                                          (1 -
                                            1 / efficientFrontierZoomLevel)) /
                                          2,
                                      efficientFrontierDomain.x[1] -
                                        ((efficientFrontierDomain.x[1] -
                                          efficientFrontierDomain.x[0]) *
                                          (1 -
                                            1 / efficientFrontierZoomLevel)) /
                                          2,
                                    ]
                                  : efficientFrontierDomain.x
                            }
                            allowDataOverflow={true}
                            label={{
                              value: "Risk",
                              position: "insideBottom",
                              offset: -6,
                              style: {
                                fill: chartTheme.axes.label,
                                fontWeight: 500,
                              },
                            }}
                          />
                          <YAxis
                            type="number"
                            dataKey="return"
                            name="Return"
                            tickFormatter={(value) =>
                              `${(value * 100).toFixed(1)}%`
                            }
                            axisLine={{ stroke: chartTheme.axes.line }}
                            tickLine={{ stroke: "transparent" }}
                            tick={{
                              fill: chartTheme.axes.tick,
                              fontSize: 12,
                              fontWeight: 500,
                            }}
                            allowDataOverflow={true}
                            domain={
                              efficientFrontierCurrentDomain?.y
                                ? efficientFrontierCurrentDomain.y
                                : efficientFrontierDomain &&
                                    efficientFrontierOriginalDomain?.y &&
                                    efficientFrontierZoomLevel > 1
                                  ? [
                                      efficientFrontierDomain.y[0] +
                                        ((efficientFrontierDomain.y[1] -
                                          efficientFrontierDomain.y[0]) *
                                          (1 -
                                            1 / efficientFrontierZoomLevel)) /
                                          2,
                                      efficientFrontierDomain.y[1] -
                                        ((efficientFrontierDomain.y[1] -
                                          efficientFrontierDomain.y[0]) *
                                          (1 -
                                            1 / efficientFrontierZoomLevel)) /
                                          2,
                                    ]
                                  : efficientFrontierDomain.y
                            }
                            label={{
                              value: "Return",
                              angle: -90,
                              position: "left",
                              offset: 16,
                              style: {
                                fill: chartTheme.axes.label,
                                fontWeight: 500,
                              },
                            }}
                          />
                          <RechartsTooltip
                            {...getRechartsTooltipProps(theme)}
                            {...(isEfficientFrontierSelecting ? { cursor: false } : {})}
                            content={({
                              active,
                              payload,
                            }: TooltipProps<ValueType, NameType>) => {
                              if (isEfficientFrontierSelecting) return null;
                              // Only show tooltip on hover (active must be true) - this is critical
                              if (!active) return null;
                              // Only show tooltip if we have valid payload with actual data
                              if (!payload || payload.length === 0) return null;

                              // Only show tooltip for portfolio points (current, optimized), CML, or frontiers
                              const firstPayload = payload[0];
                              if (!firstPayload || !firstPayload.payload)
                                return null;
                              const data =
                                firstPayload.payload as EfficientFrontierPoint;

                              // Check if this is CML by name (most reliable)
                              const isCML =
                                firstPayload.name === "Capital Market Line" ||
                                (data as any)?.type === "cml";

                              // Check if this is Efficient Frontier
                              const isEfficientFrontier =
                                firstPayload.name === "Efficient Frontier" ||
                                data.type === "frontier";

                              // Check if this is Inefficient Frontier
                              const isInefficientFrontier =
                                firstPayload.name === "Inefficient Frontier" ||
                                data.type === "inefficient_frontier";

                              // Check if this is a portfolio point
                              const isPortfolioPoint =
                                data.type === "current" ||
                                data.type === "optimized";

                              // Only show tooltip for portfolio points, CML line, Efficient Frontier, or Inefficient Frontier
                              if (
                                !isCML &&
                                !isPortfolioPoint &&
                                !isEfficientFrontier &&
                                !isInefficientFrontier
                              )
                                return null;

                              // Prevent CML tooltip from showing when hovering over Efficient Frontier or Inefficient Frontier points
                              // Prioritize frontier tooltips over CML when they overlap
                              if (isCML && payload.length > 1) {
                                const hasEfficientFrontier = payload.some(
                                  (p) =>
                                    p.name === "Efficient Frontier" ||
                                    (p.payload as any)?.type === "frontier",
                                );
                                const hasInefficientFrontier = payload.some(
                                  (p) =>
                                    p.name === "Inefficient Frontier" ||
                                    (p.payload as any)?.type ===
                                      "inefficient_frontier",
                                );
                                if (
                                  hasEfficientFrontier ||
                                  hasInefficientFrontier
                                ) {
                                  // Don't show CML tooltip when hovering over frontier lines
                                  return null;
                                }
                              }

                              // Prevent Efficient Frontier tooltip from showing when hovering over Inefficient Frontier
                              if (isEfficientFrontier && payload.length > 1) {
                                const hasInefficientFrontier = payload.some(
                                  (p) =>
                                    p.name === "Inefficient Frontier" ||
                                    (p.payload as any)?.type ===
                                      "inefficient_frontier",
                                );
                                if (hasInefficientFrontier) {
                                  // Prioritize Inefficient Frontier when both are present
                                  return null;
                                }
                              }

                              if (isEfficientFrontier) {
                                // Safety check for required properties
                                if (
                                  data.return == null ||
                                  data.risk == null ||
                                  typeof data.return !== "number" ||
                                  typeof data.risk !== "number" ||
                                  !isFinite(data.return) ||
                                  !isFinite(data.risk)
                                )
                                  return null;

                                return (
                                  <div className="space-y-0.5">
                                    <p className="font-semibold text-xs" style={{ color: "hsl(var(--muted-foreground))" }}>Efficient Frontier</p>
                                    <p className="text-[10px] opacity-80" style={{ color: chartTheme.text.secondary }}>Max return for risk level</p>
                                    <p className="text-[10px]" style={{ color: chartTheme.text.primary }}>
                                      Return {formatPercent(data.return)} · Risk {formatPercent(data.risk)}
                                      {data.sharpe_ratio != null && typeof data.sharpe_ratio === "number" && isFinite(data.sharpe_ratio) && ` · Sharpe ${data.sharpe_ratio.toFixed(2)}`}
                                    </p>
                                  </div>
                                );
                              }

                              if (isCML) {
                                return (
                                  <div className="space-y-0.5">
                                    <p className="font-semibold text-xs" style={{ color: "hsl(var(--series-market))" }}>Capital Market Line</p>
                                    <p className="text-[10px] opacity-80" style={{ color: chartTheme.text.secondary }}>Risk-free + market portfolio</p>
                                  </div>
                                );
                              }

                              if (isInefficientFrontier) {
                                // Safety check for required properties
                                if (
                                  data.return == null ||
                                  data.risk == null ||
                                  typeof data.return !== "number" ||
                                  typeof data.risk !== "number" ||
                                  !isFinite(data.return) ||
                                  !isFinite(data.risk)
                                )
                                  return null;

                                return (
                                  <div className="space-y-0.5">
                                    <p className="font-semibold text-xs" style={{ color: "hsl(var(--muted-foreground))" }}>Inefficient Frontier</p>
                                    <p className="text-[10px] opacity-80" style={{ color: chartTheme.text.secondary }}>Min return for risk level</p>
                                    <p className="text-[10px]" style={{ color: chartTheme.text.primary }}>
                                      Return {formatPercent(data.return)} · Risk {formatPercent(data.risk)}
                                    </p>
                                  </div>
                                );
                              }

                              // Safety check for required properties - must have valid numeric values
                              if (
                                data.return == null ||
                                data.risk == null ||
                                typeof data.return !== "number" ||
                                typeof data.risk !== "number" ||
                                !isFinite(data.return) ||
                                !isFinite(data.risk)
                              )
                                return null;

                              // Get current portfolio metrics for comparison
                              const currentPortfolioMetrics =
                                tripleOptimizationResults?.current_portfolio
                                  ?.metrics;
                              const showComparison =
                                data.type !== "current" &&
                                data.type !== "random" &&
                                currentPortfolioMetrics;

                              const label =
                                data.type === "current"
                                  ? "Current"
                                  : data.type === "weights_optimized"
                                    ? "Weights-Opt"
                                    : data.type === "market_optimized"
                                      ? "Market-Opt"
                                      : data.type === "optimized"
                                        ? "Optimized"
                                        : "Portfolio";
                              return (
                                <div className="space-y-0.5">
                                  <p className="font-semibold text-xs" style={{ color: chartTheme.text.primary }}>{label}</p>
                                  <p className="text-[10px]" style={{ color: chartTheme.text.primary }}>
                                    Return {formatPercent(data.return)} · Risk {formatPercent(data.risk)}
                                    {data.sharpe_ratio != null && typeof data.sharpe_ratio === "number" && isFinite(data.sharpe_ratio) && ` · Sharpe ${data.sharpe_ratio.toFixed(2)}`}
                                  </p>
                                  {showComparison && currentPortfolioMetrics && (
                                    <p className="text-[10px] opacity-80" style={{ color: chartTheme.text.secondary }}>
                                      vs Current: ΔRet {data.return >= currentPortfolioMetrics.expected_return ? "+" : ""}{formatPercent(data.return - currentPortfolioMetrics.expected_return)} · ΔRisk {data.risk < currentPortfolioMetrics.risk ? "" : "+"}{formatPercent(data.risk - currentPortfolioMetrics.risk)}
                                    </p>
                                  )}
                                </div>
                              );
                            }}
                          />
                          {/* Random Portfolios (background scatter) - Same size as Stock Universe */}
                          {visibleSeries.randomPortfolios &&
                            randomPortfolios.length > 0 && (
                              <Scatter
                                name="Random Portfolios"
                                data={randomPortfolios}
                                fill="hsl(var(--chart-grid))"
                                fillOpacity={0.3}
                                shape={(props) => {
                                  const radius = 3; // Same size as Stock Universe
                                  return (
                                    <circle
                                      cx={props.cx}
                                      cy={props.cy}
                                      r={radius}
                                      fill="hsl(var(--chart-grid))"
                                      fillOpacity={0.3}
                                      stroke="hsl(var(--muted-foreground))"
                                      strokeOpacity={0.2}
                                      strokeWidth={0.5}
                                    />
                                  );
                                }}
                              />
                            )}

                          {/* Efficient Frontier (line/curve) - Displayed as smooth line showing full curve from min variance to max return */}
                          {visibleSeries.efficientFrontier &&
                            efficientFrontier.length > 0 &&
                            (() => {
                              // Sort efficient frontier by risk to ensure proper curve display
                              const sortedFrontier = [...efficientFrontier]
                                .sort((a, b) => {
                                  const riskA = a.risk ?? 0;
                                  const riskB = b.risk ?? 0;
                                  return riskA - riskB;
                                })
                                .filter(
                                  (p) =>
                                    p.risk != null &&
                                    typeof p.risk === "number" &&
                                    isFinite(p.risk) &&
                                    p.return != null &&
                                    typeof p.return === "number" &&
                                    isFinite(p.return),
                                );

                              // Show full efficient frontier - domain already calculated to include all points
                              // No filtering needed as domain calculation includes inefficient frontier and all points
                              return sortedFrontier.length > 0 ? (
                                <Line
                                  name="Efficient Frontier"
                                  type="monotone"
                                  dataKey="return"
                                  data={sortedFrontier}
                                  stroke="hsl(var(--muted-foreground))"
                                  strokeWidth={2.5}
                                  dot={false}
                                  activeDot={{
                                    r: 4,
                                    fill: "hsl(var(--muted-foreground))",
                                    stroke: "hsl(var(--card))",
                                    strokeWidth: 2,
                                  }}
                                  isAnimationActive={true}
                                  animationDuration={1500}
                                  animationEasing="ease-out"
                                  connectNulls={true}
                                  xAxisId={0}
                                  yAxisId={0}
                                />
                              ) : null;
                            })()}

                          {/* 
                              Inefficient Frontier (lower part of hyperbola) - Displayed as dashed line
                              
                              Why it exists: The inefficient frontier represents portfolios with MINIMUM return 
                              for given risk levels (the lower part of the hyperbola). It extends beyond the 
                              global minimum variance point to show the complete mathematical structure of the 
                              optimization space. This dashed line provides visual contrast to highlight the 
                              efficient frontier (optimal portfolios) and helps users understand that portfolios 
                              below the efficient frontier are suboptimal.
                              
                              Mathematical background: In Mean-Variance Optimization, the solution forms a 
                              hyperbola. The efficient frontier is the upper branch (max return for given risk), 
                              while the inefficient frontier is the lower branch (min return for given risk). 
                              Both branches meet at the global minimum variance portfolio.
                            */}
                          {/* Inefficient Frontier - Render before Efficient Frontier so it appears behind */}
                          {visibleSeries.inefficientFrontier &&
                            inefficientFrontier.length > 0 &&
                            (() => {
                              // Sort inefficient frontier by risk (low to high)
                              const sortedInefficient = [...inefficientFrontier]
                                .sort((a, b) => {
                                  const riskA = a.risk ?? 0;
                                  const riskB = b.risk ?? 0;
                                  return riskA - riskB;
                                })
                                .filter(
                                  (p) =>
                                    p.risk != null &&
                                    typeof p.risk === "number" &&
                                    isFinite(p.risk) &&
                                    p.return != null &&
                                    typeof p.return === "number" &&
                                    isFinite(p.return),
                                );

                              // Connect to efficient frontier at min-variance point so the two branches meet
                              const sortedEfficient = [...efficientFrontier]
                                .sort((a, b) => (a.risk ?? 0) - (b.risk ?? 0))
                                .filter(
                                  (p) =>
                                    p.risk != null &&
                                    typeof p.risk === "number" &&
                                    isFinite(p.risk) &&
                                    p.return != null &&
                                    typeof p.return === "number" &&
                                    isFinite(p.return),
                                );
                              const minVarPoint = sortedEfficient[0];
                              const connectedInefficient =
                                minVarPoint && sortedInefficient.length > 0
                                  ? [
                                      { ...minVarPoint, type: "inefficient_frontier" as const },
                                      ...sortedInefficient.slice(1).map((p) => ({ ...p, type: "inefficient_frontier" as const })),
                                    ]
                                  : sortedInefficient.map((point) => ({
                                      ...point,
                                      type: "inefficient_frontier" as const,
                                    }));

                              return connectedInefficient.length > 0 ? (
                                <Line
                                  name="Inefficient Frontier"
                                  type="monotone"
                                  dataKey="return"
                                  data={connectedInefficient}
                                  stroke="hsl(var(--muted-foreground))"
                                  strokeWidth={2.5}
                                  strokeDasharray="6 4"
                                  strokeOpacity={0.7}
                                  dot={false}
                                  activeDot={{
                                    r: 6,
                                    fill: "hsl(var(--muted-foreground))",
                                    stroke: "hsl(var(--card))",
                                    strokeWidth: 2,
                                  }}
                                  isAnimationActive={true}
                                  animationDuration={1500}
                                  animationEasing="ease-out"
                                  connectNulls={true}
                                  xAxisId={0}
                                  yAxisId={0}
                                />
                              ) : null;
                            })()}

                          {/* Capital Market Line (CML) - From optimized portfolio's efficient frontier */}
                          {visibleSeries.cml &&
                            mvoResults.capital_market_line &&
                            mvoResults.capital_market_line.length > 0 && (
                              <>
                                <Line
                                  name="Capital Market Line"
                                  type="monotone"
                                  dataKey="return"
                                  data={mvoResults.capital_market_line.map(
                                    (point: any) => ({
                                      ...point,
                                      type: "cml" as const,
                                    }),
                                  )}
                                  stroke="hsl(var(--warning))"
                                  strokeWidth={2.5}
                                  strokeDasharray="5 5"
                                  dot={false}
                                  activeDot={false}
                                  isAnimationActive={true}
                                  animationDuration={1500}
                                  animationEasing="ease-out"
                                  connectNulls={true}
                                  xAxisId={0}
                                  yAxisId={0}
                                />
                                {/* Risk-Free Rate Point (Rf) - Starting point of CML */}
                                <ReferenceDot
                                  x={0}
                                  y={
                                    mvoResults?.metadata?.risk_free_rate ??
                                    0.038
                                  }
                                  r={5}
                                  fill="hsl(var(--series-market))"
                                  stroke="hsl(var(--card))"
                                  strokeWidth={2}
                                  xAxisId={0}
                                  yAxisId={0}
                                >
                                  <Label
                                    value="Rf"
                                    position="right"
                                    offset={8}
                                    style={{
                                      fontSize: 11,
                                      fontWeight: 600,
                                      fill: "hsl(var(--series-market))",
                                    }}
                                  />
                                </ReferenceDot>
                              </>
                            )}

                          {/* Current Portfolio - RED circle */}
                          {visibleSeries.currentPortfolio &&
                            tripleOptimizationResults?.current_portfolio
                              ?.metrics && (
                              <Scatter
                                name="Current Portfolio"
                                data={[
                                  {
                                    risk: tripleOptimizationResults
                                      .current_portfolio.metrics.risk,
                                    return:
                                      tripleOptimizationResults
                                        .current_portfolio.metrics
                                        .expected_return,
                                    sharpe_ratio:
                                      tripleOptimizationResults
                                        .current_portfolio.metrics.sharpe_ratio,
                                    type: "current" as const,
                                  },
                                ]}
                                fill={portfolioColors.current}
                                fillOpacity={1}
                                shape={(props) => {
                                  // Large circle with white ring for maximum visibility
                                  return (
                                    <g>
                                      {/* Outer glow effect */}
                                      <circle
                                        cx={props.cx}
                                        cy={props.cy}
                                        r={14}
                                        fill={portfolioColors.current}
                                        fillOpacity={0.2}
                                      />
                                      {/* Main circle */}
                                      <circle
                                        cx={props.cx}
                                        cy={props.cy}
                                        r={10}
                                        fill={portfolioColors.current}
                                        stroke="hsl(var(--card))"
                                        strokeWidth={3}
                                      />
                                      {/* Inner dot */}
                                      <circle
                                        cx={props.cx}
                                        cy={props.cy}
                                        r={4}
                                        fill="hsl(var(--card))"
                                      />
                                    </g>
                                  );
                                }}
                              />
                            )}

                          {/* Weights-Optimized Portfolio - diamond shape */}
                          {visibleSeries.weightsOptimized &&
                            portfolioPoints.find(
                              (p) => p.type === "weights_optimized",
                            ) && (
                              <Scatter
                                name="Weights-Optimized Portfolio"
                                data={[
                                  portfolioPoints.find(
                                    (p) => p.type === "weights_optimized",
                                  )!,
                                ]}
                                fill={portfolioColors.weightsOptimized}
                                fillOpacity={1}
                                shape={(props) => {
                                  // Diamond (rotated square)
                                  const size = 10;
                                  return (
                                    <g>
                                      {/* Outer glow */}
                                      <circle
                                        cx={props.cx}
                                        cy={props.cy}
                                        r={14}
                                        fill={portfolioColors.weightsOptimized}
                                        fillOpacity={0.2}
                                      />
                                      {/* Diamond shape */}
                                      <polygon
                                        points={[
                                          `${props.cx},${props.cy - size}`,
                                          `${props.cx + size},${props.cy}`,
                                          `${props.cx},${props.cy + size}`,
                                          `${props.cx - size},${props.cy}`,
                                        ].join(" ")}
                                        fill={portfolioColors.weightsOptimized}
                                        stroke="hsl(var(--card))"
                                        strokeWidth={2}
                                      />
                                    </g>
                                  );
                                }}
                              />
                            )}

                          {/* Market-Optimized Portfolio - star shape */}
                          {visibleSeries.marketOptimized &&
                            portfolioPoints.find(
                              (p) => p.type === "market_optimized",
                            ) && (
                              <Scatter
                                name="Market-Optimized Portfolio"
                                data={[
                                  portfolioPoints.find(
                                    (p) => p.type === "market_optimized",
                                  )!,
                                ]}
                                fill={portfolioColors.marketOptimized}
                                fillOpacity={1}
                                shape={(props) => {
                                  // 5-point star for market-optimized portfolio
                                  const outerR = 12;
                                  const innerR = 5;
                                  const points = [];
                                  for (let i = 0; i < 10; i++) {
                                    const r = i % 2 === 0 ? outerR : innerR;
                                    const angle =
                                      ((i * 36 - 90) * Math.PI) / 180;
                                    points.push(
                                      `${props.cx + r * Math.cos(angle)},${props.cy + r * Math.sin(angle)}`,
                                    );
                                  }
                                  return (
                                    <g>
                                      {/* Outer glow */}
                                      <circle
                                        cx={props.cx}
                                        cy={props.cy}
                                        r={16}
                                        fill={portfolioColors.marketOptimized}
                                        fillOpacity={0.2}
                                      />
                                      {/* Star shape */}
                                      <polygon
                                        points={points.join(" ")}
                                        fill={portfolioColors.marketOptimized}
                                        stroke="hsl(var(--card))"
                                        strokeWidth={2}
                                      />
                                    </g>
                                  );
                                }}
                              />
                            )}

                          {/* Legacy: Optimized Portfolio (for backward compatibility) */}
                          {!tripleOptimizationResults &&
                            portfolioPoints.find(
                              (p) => p.type === "optimized",
                            ) && (
                              <Scatter
                                name="Optimized Portfolio"
                                data={[
                                  portfolioPoints.find(
                                    (p) => p.type === "optimized",
                                  )!,
                                ]}
                                fill={portfolioColors.marketOptimized}
                                fillOpacity={1}
                                shape={(props) => {
                                  const outerR = 12;
                                  const innerR = 5;
                                  const points = [];
                                  for (let i = 0; i < 10; i++) {
                                    const r = i % 2 === 0 ? outerR : innerR;
                                    const angle =
                                      ((i * 36 - 90) * Math.PI) / 180;
                                    points.push(
                                      `${props.cx + r * Math.cos(angle)},${props.cy + r * Math.sin(angle)}`,
                                    );
                                  }
                                  return (
                                    <g>
                                      <circle
                                        cx={props.cx}
                                        cy={props.cy}
                                        r={16}
                                        fill={portfolioColors.marketOptimized}
                                        fillOpacity={0.2}
                                      />
                                      <polygon
                                        points={points.join(" ")}
                                        fill={portfolioColors.marketOptimized}
                                        stroke="hsl(var(--card))"
                                        strokeWidth={2}
                                      />
                                    </g>
                                  );
                                }}
                              />
                            )}

                          {/* Box Zoom Selection Area - Standard Recharts ReferenceArea */}
                          {efficientFrontierSelectionBoxData && (
                            <ReferenceArea
                              x1={Math.min(
                                efficientFrontierSelectionBoxData.start.x,
                                efficientFrontierSelectionBoxData.end.x,
                              )}
                              x2={Math.max(
                                efficientFrontierSelectionBoxData.start.x,
                                efficientFrontierSelectionBoxData.end.x,
                              )}
                              y1={Math.min(
                                efficientFrontierSelectionBoxData.start.y,
                                efficientFrontierSelectionBoxData.end.y,
                              )}
                              y2={Math.max(
                                efficientFrontierSelectionBoxData.start.y,
                                efficientFrontierSelectionBoxData.end.y,
                              )}
                              stroke="hsl(var(--info))"
                              strokeOpacity={0.6}
                              fill="hsl(var(--info))"
                              fillOpacity={0.15}
                              strokeWidth={2}
                              strokeDasharray="5 5"
                            />
                          )}
                        </ComposedChart>
                      </ResponsiveContainer>
                    ) : (
                      <div
                        className="flex h-full items-center justify-center text-sm"
                        style={{ color: chartTheme.text.secondary }}
                      >
                        <div className="text-center">
                          <BarChart3 className="h-12 w-12 mx-auto mb-4 opacity-50" />
                          <p>
                            Run portfolio optimization to generate efficient
                            frontier analysis.
                          </p>
                          <p className="text-xs mt-2">
                            Click the "Optimize" button in the Optimization tab
                            to get started.
                          </p>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Collapsible educational section: below graph, between chart and portfolio comparison */}
                  <div className="pt-4">
                    <Collapsible
                      open={understandingChartOpen}
                      onOpenChange={handleUnderstandingChartOpenChange}
                      className="group rounded-md border"
                      style={{ borderColor: chartTheme.border }}
                    >
                      <CollapsibleTrigger
                        className="flex w-full items-center justify-between px-3 py-2 text-left text-xs font-medium transition-colors hover:opacity-90"
                        style={{
                          color: chartTheme.text.primary,
                          background: chartTheme.canvas,
                        }}
                      >
                        <div className="flex items-center gap-1.5">
                          <BookOpen
                            className="h-3.5 w-3.5 shrink-0"
                            style={{ color: chartTheme.text.secondary }}
                          />
                          <span>Understanding this chart</span>
                          <FinanceTooltip term="efficient_frontier" />
                        </div>
                        <ChevronDown
                          className="h-3.5 w-3.5 shrink-0 transition-transform duration-200 group-data-[state=open]:rotate-180"
                          style={{ color: chartTheme.text.secondary }}
                        />
                      </CollapsibleTrigger>
                      <CollapsibleContent>
                        <div
                          className="border-t px-3 py-3 text-xs space-y-3 max-h-[280px] overflow-y-auto"
                          style={{
                            borderColor: chartTheme.border,
                            color: chartTheme.text.secondary,
                            background: chartTheme.cardBackground,
                          }}
                        >
                          <section>
                            <p
                              className="font-semibold mb-1"
                              style={{ color: chartTheme.text.primary }}
                            >
                              Risk and return tradeoff
                            </p>
                            <p>
                              Average return and volatility are positively related. In equilibrium, a higher average return is
                              associated with higher risk. The relationship is
                              analogous to yield and credit risk in fixed
                              income: greater reward typically requires bearing
                              more uncertainty.{" "}
                              {efficientFrontierExplanationMetrics?.hasOptimal && (
                                <>
                                  Your current portfolio implies{" "}
                                  <strong
                                    style={{
                                      color: chartTheme.text.primary,
                                    }}
                                  >
                                    {
                                      efficientFrontierExplanationMetrics.currentReturn
                                    }
                                    %
                                  </strong>{" "}
                                  average yearly return at{" "}
                                  <strong
                                    style={{
                                      color: chartTheme.text.primary,
                                    }}
                                  >
                                    {
                                      efficientFrontierExplanationMetrics.currentRisk
                                    }
                                    %
                                  </strong>{" "}
                                  volatility. The market-optimized portfolio
                                  targets{" "}
                                  <strong
                                    style={{
                                      color: chartTheme.text.primary,
                                    }}
                                  >
                                    {
                                      efficientFrontierExplanationMetrics.optimalReturn
                                    }
                                    %
                                  </strong>{" "}
                                  return at{" "}
                                  <strong
                                    style={{
                                      color: chartTheme.text.primary,
                                    }}
                                  >
                                    {
                                      efficientFrontierExplanationMetrics.optimalRisk
                                    }
                                    %
                                  </strong>{" "}
                                  volatility.
                                </>
                              )}
                            </p>
                          </section>
                          <section
                            className="pt-2 border-t"
                            style={{ borderColor: chartTheme.border }}
                          >
                            <p
                              className="font-semibold mb-1"
                              style={{ color: chartTheme.text.primary }}
                            >
                              Markowitz optimization
                            </p>
                            <p>
                              The curve is the mean-variance efficient set:
                              portfolios that maximize the average yearly return for a given level of risk, as formalized by Harry
                              Markowitz (1952). It is the investment analogue of
                              a production-possibility frontier, the boundary of
                              achievable risk and return outcomes.{" "}
                              {efficientFrontierExplanationMetrics?.hasOptimal &&
                                efficientFrontierExplanationMetrics.currentSharpe !==
                                  "—" &&
                                efficientFrontierExplanationMetrics.optimalSharpe !==
                                  "—" && (
                                  <>
                                    Moving toward the frontier can raise the
                                    Sharpe ratio from{" "}
                                    <strong
                                      style={{
                                        color: chartTheme.text.primary,
                                      }}
                                    >
                                      {
                                        efficientFrontierExplanationMetrics.currentSharpe
                                      }
                                    </strong>{" "}
                                    to{" "}
                                    <strong
                                      style={{
                                        color: chartTheme.text.primary,
                                      }}
                                    >
                                      {
                                        efficientFrontierExplanationMetrics.optimalSharpe
                                      }
                                    </strong>
                                    .
                                  </>
                                )}
                            </p>
                          </section>
                          <section
                            className="pt-2 border-t"
                            style={{ borderColor: chartTheme.border }}
                          >
                            <p
                              className="font-semibold mb-1"
                              style={{ color: chartTheme.text.primary }}
                            >
                              Diversification benefit
                            </p>
                            <p>
                              Efficient portfolios exploit diversification.
                              Holding assets whose returns are not perfectly
                              correlated reduces portfolio variance without
                              sacrificing return proportionally. The idea is
                              analogous to a structural truss, where load is
                              distributed across members so that no single
                              element bears the full stress.{" "}
                              {efficientFrontierExplanationMetrics?.hasOptimal &&
                                efficientFrontierExplanationMetrics.riskReductionPct !==
                                  "—" &&
                                Number(
                                  efficientFrontierExplanationMetrics.riskReductionPct,
                                ) > 0 && (
                                  <>
                                    The optimized portfolio can lower volatility
                                    by approximately{" "}
                                    <strong
                                      style={{
                                        color: chartTheme.text.primary,
                                      }}
                                    >
                                      {
                                        efficientFrontierExplanationMetrics.riskReductionPct
                                      }
                                      %
                                    </strong>{" "}
                                    while targeting similar or higher return.
                                  </>
                                )}
                            </p>
                          </section>
                          <section
                            className="pt-2 border-t"
                            style={{ borderColor: chartTheme.border }}
                          >
                            <p
                              className="font-semibold mb-1"
                              style={{ color: chartTheme.text.primary }}
                            >
                              Interpretation of positions
                            </p>
                            <p>
                              Points above the curve are not attainable. Points
                              on the curve are mean-variance efficient. Points
                              below are dominated: another portfolio offers the
                              same return with lower risk, or higher return for
                              the same risk. The current portfolio (red) and the
                              optimized portfolio (green star or blue diamond)
                              can be compared accordingly. Moving toward the
                              frontier improves the risk-adjusted outcome.
                            </p>
                          </section>
                          <section
                            className="pt-2 border-t"
                            style={{ borderColor: chartTheme.border }}
                          >
                            <p
                              className="font-semibold mb-1"
                              style={{ color: chartTheme.text.primary }}
                            >
                              Capital Market Line (CML)
                            </p>
                            <p>
                              The purple dashed line represents combinations of
                              the risk-free asset and the tangency (market)
                              portfolio. It is the efficient way to choose
                              exposure to market risk, analogous to a single
                              control that moves allocation along the optimal
                              trade-off from the risk-free rate to the market
                              portfolio.
                            </p>
                          </section>
                          <section
                            className="pt-2 border-t"
                            style={{ borderColor: chartTheme.border }}
                          >
                            <p
                              className="font-semibold mb-1"
                              style={{ color: chartTheme.text.primary }}
                            >
                              Weights-optimized vs market-optimized
                            </p>
                            <p>
                              The weights-optimized portfolio (blue diamond)
                              optimizes only the allocation across your chosen
                              assets. The market-optimized portfolio (green
                              star) also considers a risk-free asset and targets
                              maximum Sharpe ratio. In some cases the
                              weights-optimized portfolio can outperform the
                              market-optimized one. That can happen when your
                              universe contains names with strong expected
                              returns that the optimizer tilts into.{" "}
                              {tripleOptimizationResults
                                ?.weights_optimized_portfolio
                                ?.optimized_portfolio?.tickers?.[0] ? (
                                <>
                                  For example, a holding such as{" "}
                                  <strong
                                    style={{
                                      color: chartTheme.text.primary,
                                    }}
                                  >
                                    {
                                      tripleOptimizationResults
                                        .weights_optimized_portfolio
                                        .optimized_portfolio.tickers[0]
                                    }
                                  </strong>{" "}
                                  may have a higher average return in the model
                                  than the average market exposure, so the
                                  weights-optimized solution can lean into it
                                  and achieve a better risk-adjusted result than
                                  the market portfolio alone.
                                </>
                              ) : (
                                <>
                                  For example, certain names in the
                                  weights-optimized portfolio may have higher average returns in the model than the average
                                  market exposure. The optimizer can then tilt
                                  into those names and deliver a better
                                  risk-adjusted result than the market portfolio
                                  alone.
                                </>
                              )}
                            </p>
                          </section>
                        </div>
                      </CollapsibleContent>
                    </Collapsible>
                  </div>

                  {/* Legend and Results Summary - Outside CardContent */}
                  {/* The comparison holds even when the frontier could not be drawn */}
                  {mvoResults ? (
                    <div className="px-6 pb-6 space-y-4">
                      {/* Chart Legend */}
                      <div className="flex flex-wrap gap-4 text-xs justify-center pt-2">
                        {randomPortfolios.length > 0 && (
                          <div className="flex items-center gap-2">
                            <div
                              className="w-3 h-3 rounded-full"
                              style={{ backgroundColor: "hsl(var(--chart-grid))" }}
                            ></div>
                            <span style={{ color: chartTheme.text.secondary }}>
                              Random Portfolios ({randomPortfolios.length})
                            </span>
                          </div>
                        )}
                        {mvoResults.capital_market_line &&
                          mvoResults.capital_market_line.length > 0 && (
                            <div className="flex items-center gap-2">
                              <div
                                className="w-3 h-0.5"
                                style={{
                                  background: "hsl(var(--series-market))",
                                  borderTop: "2px dashed hsl(var(--series-market))",
                                }}
                              ></div>
                              <span
                                style={{ color: chartTheme.text.secondary }}
                              >
                                Capital Market Line (CML)
                              </span>
                            </div>
                          )}
                        {efficientFrontier.length > 0 && (
                          <div className="flex items-center gap-2">
                            <div className="w-3 h-3 rounded-full bg-muted-foreground"></div>
                            <span style={{ color: chartTheme.text.secondary }}>
                              Efficient Frontier
                            </span>
                          </div>
                        )}
                        {tripleOptimizationResults ? (
                          <>
                            <div className="flex items-center gap-2">
                              <div className="w-4 h-4 rounded-full bg-loss/10 border-2 border-background shadow"></div>
                              <span
                                style={{ color: chartTheme.text.secondary }}
                              >
                                Current Portfolio
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <div
                                className="w-3 h-3 rotate-45"
                                style={{
                                  width: "12px",
                                  height: "12px",
                                  backgroundColor: portfolioColors.weightsOptimized,
                                  border: "2px solid white",
                                }}
                              ></div>
                              <span
                                style={{ color: chartTheme.text.secondary }}
                              >
                                Weights-Optimized
                              </span>
                            </div>
                            {tripleOptimizationResults.market_optimized_portfolio && (
                              <div className="flex items-center gap-2">
                                <svg width="14" height="14" viewBox="0 0 16 16">
                                  <polygon
                                    points="8,1 10,6 15,6 11,9 13,15 8,11 3,15 5,9 1,6 6,6"
                                    fill={portfolioColors.marketOptimized}
                                    stroke="hsl(var(--card))"
                                    strokeWidth="0.5"
                                  />
                                </svg>
                                <span
                                  style={{ color: chartTheme.text.secondary }}
                                >
                                  Market-Optimized
                                </span>
                              </div>
                            )}
                          </>
                        ) : (
                          <>
                            {mvoResults.current_portfolio && (
                              <div className="flex items-center gap-2">
                                <div className="w-4 h-4 rounded-full bg-loss/10 border-2 border-background shadow"></div>
                                <span
                                  style={{ color: chartTheme.text.secondary }}
                                >
                                  Current Portfolio
                                </span>
                              </div>
                            )}
                            {mvoResults.optimized_portfolio && (
                              <div className="flex items-center gap-2">
                                <div className="w-4 h-4 rotate-45 bg-warning border-2 border-background shadow"></div>
                                <span
                                  style={{ color: chartTheme.text.secondary }}
                                >
                                  Optimized Portfolio
                                </span>
                              </div>
                            )}
                          </>
                        )}
                      </div>

                      {tripleOptimizationResults && (
                        <PortfolioComparisonTable
                          tripleOptimizationResults={tripleOptimizationResults}
                          selectedPortfolio={selectedPortfolio}
                          onPortfolioSelect={setSelectedPortfolio}
                        />
                      )}

                      {/* Optimized Portfolio Allocations (neutral text, market identity marker) */}
                      {mvoResults?.optimized_portfolio?.weights &&
                        Object.keys(mvoResults.optimized_portfolio.weights)
                          .length > 0 && (
                          <div
                            className="space-y-4 mt-6 pt-6"
                            style={{
                              borderTop: `1px solid ${chartTheme.border}`,
                            }}
                          >
                            <h5
                              className="font-semibold flex items-center gap-2"
                              style={{ color: chartTheme.text.primary }}
                            >
                              <svg width="16" height="16" viewBox="0 0 16 16">
                                <polygon
                                  points="8,1 10,6 15,6 11,9 13,15 8,11 3,15 5,9 1,6 6,6"
                                  fill={portfolioColors.marketOptimized}
                                  stroke="hsl(var(--card))"
                                  strokeWidth="1"
                                />
                              </svg>
                              Optimized Portfolio Allocations
                            </h5>
                            <DataTable
                              caption="Optimized portfolio allocations"
                              stickyFirst={false}
                              minWidth={280}
                              columns={[
                                { key: "rank", header: "#", align: "left", className: "w-10 text-muted-foreground" },
                                { key: "ticker", header: "Ticker", align: "left" },
                                { key: "weight", header: "Weight" },
                                { key: "value", header: "Amount" },
                              ]}
                              rows={Object.entries(mvoResults.optimized_portfolio.weights)
                                .sort(([, a], [, b]) => (b as number) - (a as number))
                                .slice(0, 6)
                                .map(([ticker, weight], index) => ({
                                  key: ticker,
                                  cells: {
                                    rank: index + 1,
                                    ticker,
                                    weight: `${((weight as number) * 100).toFixed(1)}%`,
                                    value: formatSEK((weight as number) * capital),
                                  },
                                }))}
                            />
                          </div>
                        )}
                    </div>
                  ) : null}
                </ChartPanel>
              </div>
            </TabsContent>

            {/* Recommendations Tab */}
            <TabsContent value="recommendations" className="space-y-6">
              <div className="text-center mb-6">
                <h3 className="text-xl font-semibold mb-2">
                  Optimization Recommendations
                </h3>
                <p className="text-muted-foreground">
                  {mvoResults
                    ? "Personalized insights based on your optimization results"
                    : "Run optimization to get personalized recommendations"}
                </p>
              </div>

              {/* Dynamic Recommendations based on Optimization Results */}
              {tripleOptimizationResults ? (
                <div className="space-y-6">
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-lg">
                        Performance Summary
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <PerformanceSummaryCard
                        tripleOptimizationResults={tripleOptimizationResults}
                        selectedPortfolio={selectedPortfolio || "current"}
                        riskProfile={riskProfile}
                        noCard
                      />
                    </CardContent>
                  </Card>
                  {tripleOptimizationResults.comparison?.quality_scores && (
                    <QualityScoreCard
                      qualityData={tripleOptimizationResults.comparison.quality_scores}
                      selectedPortfolio={selectedPortfolio || "current"}
                      isTriple
                    />
                  )}
                  {tripleOptimizationResults.comparison?.monte_carlo && (
                    <MonteCarloCard
                      monteCarloData={tripleOptimizationResults.comparison.monte_carlo}
                      capital={capital}
                      selectedPortfolio={selectedPortfolio || "current"}
                      isTriple
                    />
                  )}
                </div>
              ) : (
                /* Pre-optimization recommendations */
                <Card>
                  <CardHeader>
                    <CardTitle className="text-lg">Getting Started</CardTitle>
                    <p className="text-muted-foreground">
                      Run the optimization to get personalized recommendations
                    </p>
                  </CardHeader>
                  <CardContent className="space-y-6">
                    <div className="flex items-start gap-3 p-4 bg-info/10 rounded-lg border border-info/30">
                      <Info className="h-5 w-5 text-info mt-0.5" />
                      <div>
                        <div className="font-medium text-info">
                          Step 1: Run Optimization
                        </div>
                        <div className="text-sm text-info">
                          Go to the "Optimization" tab and click "Optimize &
                          Compare" to analyze your portfolio against the best
                          available options.
                        </div>
                      </div>
                    </div>

                    {/* Risk Profile Specific Pre-recommendations */}
                    <div className="bg-muted rounded-lg p-6 border border-border">
                      <h4 className="font-medium text-info mb-3">
                        General Tips for {getRiskProfileDisplay()}{" "}
                        Investors
                      </h4>
                      <div className="text-sm text-info space-y-2">
                        {riskProfile === "very-conservative" && (
                          <>
                            <p>
                              • Focus on capital preservation with stable
                              dividend stocks
                            </p>
                            <p>• Favour shares whose price has moved little</p>
                            <p>
                              • Maintain high diversification across defensive
                              sectors
                            </p>
                          </>
                        )}
                        {riskProfile === "conservative" && (
                          <>
                            <p>
                              • Balance income generation with moderate growth
                            </p>
                            <p>
                              • Include blue-chip stocks with strong
                              fundamentals
                            </p>
                            <p>
                              • Consider shares in defensive sectors for stability
                            </p>
                          </>
                        )}
                        {riskProfile === "moderate" && (
                          <>
                            <p>
                              • Seek balanced growth across multiple sectors
                            </p>
                            <p>• Include both value and growth stocks</p>
                            <p>• Consider international diversification</p>
                          </>
                        )}
                        {riskProfile === "aggressive" && (
                          <>
                            <p>
                              • Focus on high-growth technology and innovation
                            </p>
                            <p>• Consider emerging market exposure</p>
                            <p>• Include momentum-driven stocks</p>
                          </>
                        )}
                        {riskProfile === "very-aggressive" && (
                          <>
                            <p>
                              • Maximize growth potential with high-conviction
                              picks
                            </p>
                            <p>• Consider several shares in a sector you follow</p>
                            <p>• Include disruptive technology companies</p>
                          </>
                        )}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              )}
            </TabsContent>
          </Tabs>

          {/* Navigation */}
          <StickyNav
            onPrev={onPrev}
            onNext={handleOptimizationContinue}
            prevLabel="Previous"
            nextLabel="Continue"
            nextDisabled={optimizationContinueDisabled}
          />
          <DataSourceAttribution />
        </CardContent>
      </Card>
    </div>
    </LandscapeHint>
  );
};
