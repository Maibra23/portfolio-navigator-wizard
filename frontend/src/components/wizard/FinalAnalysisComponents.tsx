/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Shared Final Analysis components: Performance Summary, Quality Score, Monte Carlo.
 * Used in FinalizePortfolio Tab 3 (Final Analysis) and aligned with PortfolioOptimization Recommendations tab.
 */
import { formatPct, formatRatio, formatSEK } from "@/lib/format";
import { isFigure, type PortfolioFigures } from "@/lib/portfolioMetrics";
import React, { useState } from "react";
import { portfolio as portfolioIdentity } from "@/lib/seriesColors";
import { KeyValueList } from "@/components/app/KeyValueList";
import { DataTable } from "@/components/app/DataTable";
import { SeriesMarker } from "@/components/app/SeriesMarker";
import { PercentileStrip } from "@/components/app/PercentileStrip";
import { mergeHistograms } from "@/lib/histogram";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  CheckCircle,
  AlertTriangle,
  Info,
  Shield,
  TrendingUp,
  Award,
  Activity,
  AlertCircle,
  LineChart,
  TrendingDown,
  Eye,
  EyeOff,
  BookOpen,
  ChevronDown,
} from "lucide-react";
import {
  ResponsiveContainer,
  AreaChart,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip as RechartsTooltip,
  Legend,
  Area,
  ReferenceLine,
  TooltipProps,
} from "recharts";
import { ValueType, NameType } from "recharts/types/component/DefaultTooltipContent";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { useTheme } from "@/hooks/useTheme";
import { getChartTheme } from "@/utils/chartThemes";
import { getRechartsTooltipProps } from "@/utils/rechartsTooltipConfig";
import { colors, bgColors, borderColors, getValueColor } from "@/utils/semanticColors";

// ---------------------------------------------------------------------------
// Types (aligned with PortfolioOptimization / triple optimization API)
// ---------------------------------------------------------------------------

export interface MonteCarloResult {
  simulated_returns?: number[];
  percentiles: {
    p5: number;
    p25: number;
    p50: number;
    p75: number;
    p95: number;
  };
  probability_positive?: number;
  probability_loss_thresholds?: {
    loss_5pct: number;
    loss_10pct: number;
    loss_20pct: number;
    loss_30pct: number;
  };
  histogram_data: Array<{
    return: number;
    return_pct: number;
    count: number;
    frequency: number;
  }>;
  statistics?: {
    mean: number;
    std: number;
    min: number;
    max: number;
    median: number;
  };
  probability_statements?: string[];
  parameters?: {
    expected_return: number;
    risk: number;
    num_simulations: number;
    time_horizon_years: number;
  };
}

export interface QualityScoreResult {
  composite_score: number;
  rating: string;
  rating_color?: string;
  factor_breakdown?: {
    risk_profile_compliance?: {
      score: number;
      weight?: number;
      label?: string;
      description?: string;
    };
    sortino_ratio?: {
      score: number;
      raw_value?: number;
      weight?: number;
      label?: string;
      description?: string;
    };
    diversification?: {
      score: number;
      weight?: number;
      label?: string;
      description?: string;
    };
    consistency?: {
      score: number;
      weight?: number;
      label?: string;
      description?: string;
    };
  };
  weights_used?: Record<string, number>;
}

/** null when one of the figures is missing */
const difference = (a: number | null | undefined, b: number | null | undefined) =>
  isFigure(a) && isFigure(b) ? a - b : null;

export interface TripleOptimizationResponse {
  current_portfolio: {
    tickers: string[];
    weights: Record<string, number>;
    metrics: PortfolioFigures;
  };
  weights_optimized_portfolio: {
    optimized_portfolio: {
      tickers: string[];
      weights: Record<string, number>;
      metrics: PortfolioFigures;
    };
  };
  market_optimized_portfolio: {
    optimized_portfolio: {
      tickers: string[];
      weights: Record<string, number>;
      metrics: PortfolioFigures;
    };
  } | null;
  comparison?: {
    monte_carlo?: {
      current: MonteCarloResult;
      weights: MonteCarloResult;
      market: MonteCarloResult | null;
    };
    quality_scores?: {
      current: QualityScoreResult;
      weights: QualityScoreResult;
      market: QualityScoreResult | null;
    };
  };
  optimization_metadata?: {
    recommendation?: "current" | "weights" | "market";
    [key: string]: any;
  };
}

// ---------------------------------------------------------------------------
// Performance Summary Card
// ---------------------------------------------------------------------------

export const PerformanceSummaryCard = ({
  tripleOptimizationResults,
  selectedPortfolio,
  riskProfile,
  noCard = false,
}: {
  tripleOptimizationResults: TripleOptimizationResponse | null;
  selectedPortfolio: "current" | "weights" | "market";
  riskProfile: string;
  /** When true, render only the summary content (no Card wrapper) for embedding in another card */
  noCard?: boolean;
}) => {
  if (!tripleOptimizationResults) return null;

  const current = tripleOptimizationResults.current_portfolio?.metrics;
  let selected: PortfolioFigures | undefined;
  let selectedLabel = "Selected";

  if (selectedPortfolio === "weights") {
    selected =
      tripleOptimizationResults.weights_optimized_portfolio?.optimized_portfolio
        ?.metrics;
    selectedLabel = "Weights-Optimized";
  } else if (
    selectedPortfolio === "market" &&
    tripleOptimizationResults.market_optimized_portfolio
  ) {
    selected =
      tripleOptimizationResults.market_optimized_portfolio.optimized_portfolio
        ?.metrics;
    selectedLabel = "Market-Optimized";
  } else {
    selected = current;
    selectedLabel = "Current";
  }

  // The current portfolio has nothing to be compared with, so its own figures are shown
  const compared = selected !== current;
  const returnDiff = difference(selected?.compound_return, current?.compound_return);
  const riskDiff = difference(selected?.risk, current?.risk);
  const sharpeDiff = difference(selected?.sharpe_ratio, current?.sharpe_ratio);

  const riskProfileMaxRisk: Record<string, number> = {
    "very-conservative": 0.18,
    conservative: 0.25,
    moderate: 0.32,
    aggressive: 0.35,
    "very-aggressive": 0.47,
  };
  const maxRisk = riskProfileMaxRisk[riskProfile] || 0.32;
  const selectedRisk = selected?.risk;
  if (!isFigure(selectedRisk)) return null;
  const isCompliant = selectedRisk <= maxRisk;

  const content = (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 w-full">
          <div className="p-4 rounded-lg bg-muted/50 border border-border flex-1 min-w-0">
            <div className="text-sm font-medium text-muted-foreground mb-2">
              {compared ? `Change from Current to ${selectedLabel}` : "Current portfolio"}
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="flex flex-col">
                <span className="text-xs text-muted-foreground">Yearly return</span>
                <span
                  className={`font-semibold text-sm ${(compared ? returnDiff : selected?.compound_return) >= 0 ? "text-gain" : "text-loss"}`}
                >
                  {compared
                    ? formatPct(returnDiff, { signed: true })
                    : formatPct(selected?.compound_return)}
                </span>
              </div>
              <div className="flex flex-col">
                <span className="text-xs text-muted-foreground">Risk</span>
                <span
                  className={`font-semibold text-sm ${!compared ? "text-foreground" : riskDiff <= 0 ? "text-gain" : "text-loss"}`}
                >
                  {compared ? formatPct(riskDiff, { signed: true }) : formatPct(selectedRisk)}
                </span>
              </div>
              <div className="flex flex-col">
                <span className="text-xs text-muted-foreground">Sharpe</span>
                <span
                  className={`font-semibold text-sm ${(compared ? sharpeDiff : selected?.sharpe_ratio) >= 0 ? "text-gain" : "text-loss"}`}
                >
                  {compared && sharpeDiff > 0 ? "+" : ""}
                  {formatRatio(compared ? sharpeDiff : selected?.sharpe_ratio)}
                </span>
              </div>
            </div>
          </div>
          <div className="p-4 rounded-lg bg-muted/50 border border-border flex-1 min-w-0">
            <div className="text-sm font-medium text-muted-foreground mb-2">
              Risk Profile Compliance
            </div>
            <div className="grid grid-cols-3 gap-3 items-center">
              <div className="flex flex-col">
                <span className="text-xs text-muted-foreground">
                  Max Allowed
                </span>
                <span className="font-semibold text-sm text-primary">
                  {(maxRisk * 100).toFixed(0)}%
                </span>
              </div>
              <div className="flex flex-col">
                <span className="text-xs text-muted-foreground">Your Risk</span>
                <span
                  className={`font-semibold text-sm ${isCompliant ? "text-gain" : "text-loss"}`}
                >
                  {(selectedRisk * 100).toFixed(1)}%
                </span>
              </div>
              <div className="flex flex-col">
                <span className="text-xs text-muted-foreground">Status</span>
                <Badge
                  variant={isCompliant ? "default" : "destructive"}
                  className={
                    isCompliant ? "bg-gain" : ""
                  }
                >
                  {isCompliant ? "Compliant" : "Over Limit"}
                </Badge>
              </div>
            </div>
          </div>
        </div>
  );

  if (noCard) return content;
  return (
    <Card className="w-full">
      <CardHeader className="pb-2">
        <CardTitle className="text-lg">Performance Summary</CardTitle>
      </CardHeader>
      <CardContent className="pt-0">{content}</CardContent>
    </Card>
  );
};

// ---------------------------------------------------------------------------
// Quality Score Card
// ---------------------------------------------------------------------------

const getScoreColor = (score: number) => {
  if (score >= 80) return "text-gain";
  if (score >= 60) return "text-info";
  if (score >= 40) return "text-warning";
  return "text-loss";
};

const getScoreBarColor = (score: number) => {
  if (score >= 80) return "hsl(var(--gain))";
  if (score >= 60) return "hsl(var(--info))";
  if (score >= 40) return "hsl(var(--warning))";
  return "hsl(var(--loss))";
};

export const QualityScoreCard = ({
  qualityData,
  selectedPortfolio,
  isTriple,
}: {
  qualityData: {
    current: QualityScoreResult;
    weights?: QualityScoreResult;
    market?: QualityScoreResult | null;
    optimized?: QualityScoreResult;
  };
  selectedPortfolio: "current" | "weights" | "market";
  isTriple: boolean;
}) => {
  const { theme } = useTheme();
  const chartTheme = getChartTheme(theme);
  const tripleQuality = qualityData as {
    current: QualityScoreResult;
    weights: QualityScoreResult;
    market?: QualityScoreResult | null;
  };
  const selectedData =
    selectedPortfolio === "market" && tripleQuality.market
      ? tripleQuality.market
      : selectedPortfolio === "weights"
        ? tripleQuality.weights
        : tripleQuality.current;

  const score = selectedData.composite_score;
  const rating = selectedData.rating || "N/A";

  const factors = [
    {
      name:
        selectedData.factor_breakdown?.risk_profile_compliance?.label ||
        "Risk Profile Compliance",
      score: selectedData.factor_breakdown?.risk_profile_compliance?.score,
      description:
        selectedData.factor_breakdown?.risk_profile_compliance?.description ||
        "How well the portfolio matches your risk profile",
      icon: Shield,
    },
    {
      name:
        selectedData.factor_breakdown?.sortino_ratio?.label ||
        "Downside Protection",
      score: selectedData.factor_breakdown?.sortino_ratio?.score,
      description:
        selectedData.factor_breakdown?.sortino_ratio?.description ||
        "Resilience during market downturns",
      icon: TrendingDown,
    },
    {
      name:
        selectedData.factor_breakdown?.diversification?.label ||
        "Diversification",
      score: selectedData.factor_breakdown?.diversification?.score,
      description:
        selectedData.factor_breakdown?.diversification?.description ||
        "Spread of risk across different assets",
      icon: Activity,
    },
    {
      name: selectedData.factor_breakdown?.consistency?.label || "Consistency",
      score: selectedData.factor_breakdown?.consistency?.score,
      description:
        selectedData.factor_breakdown?.consistency?.description ||
        "Stability and predictability of returns",
      icon: LineChart,
    },
  ];

  return (
    <Card className="border-2 border-series-market/30">
      <CardHeader>
        <CardTitle className="text-lg flex items-center gap-2">
          <Award className={`h-5 w-5 ${colors.secondary}`} />
          Multi-Factor Quality Analysis
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          Comprehensive portfolio quality assessment
        </p>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="flex items-center gap-6">
          <div className="relative w-32 h-32">
            <svg className="transform -rotate-90 w-32 h-32">
              <circle
                cx="64"
                cy="64"
                r="56"
                stroke={chartTheme.border}
                strokeWidth="12"
                fill="none"
              />
              <circle
                cx="64"
                cy="64"
                r="56"
                stroke={getScoreBarColor(score)}
                strokeWidth="12"
                fill="none"
                strokeDasharray={`${(score / 100) * 351.86} 351.86`}
                strokeLinecap="round"
              />
            </svg>
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="text-center">
                <div className={`text-3xl font-bold ${getScoreColor(score)}`}>
                  {score.toFixed(0)}
                </div>
                <div className="text-xs text-muted-foreground">out of 100</div>
              </div>
            </div>
          </div>
          <div className="flex-1">
            <div className="mb-2">
              <Badge
                className="text-sm px-3 py-1"
                style={{ backgroundColor: getScoreBarColor(score) }}
              >
                {rating}
              </Badge>
            </div>
            <h3 className="text-xl font-bold mb-1">Composite Quality Score</h3>
            <p className="text-sm text-muted-foreground">
              Your portfolio scores {score.toFixed(0)}/100 across all quality
              factors
            </p>
          </div>
        </div>
        <div className="space-y-4">
          <h4 className="font-semibold text-sm text-muted-foreground flex items-center gap-2">
            <Info className="h-4 w-4" />
            Factor Breakdown
          </h4>
          <KeyValueList
            items={factors.map((factor) => {
              const Icon = factor.icon;
              return {
                label: (
                  <span className="flex items-center gap-2 text-foreground">
                    <Icon className="h-4 w-4 text-muted-foreground" aria-hidden />
                    <span className="text-sm font-medium">{factor.name}</span>
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Info className="h-3 w-3 text-muted-foreground cursor-help" aria-label={`About ${factor.name}`} />
              </TooltipTrigger>
              <TooltipContent side="top" className="max-w-xs">
                {factor.description}
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
                  </span>
                ),
                hint: (
                  <>
                    <span className="mt-1.5 block h-1.5 w-full min-w-[8rem] overflow-hidden rounded-full bg-muted" aria-hidden>
                      <span
                        className="block h-full rounded-full transition-all duration-500"
                        style={isFigure(factor.score)
                          ? { width: `${factor.score}%`, backgroundColor: getScoreBarColor(factor.score) }
                          : { width: 0 }}
                      />
                    </span>
                    <span className="mt-1 block italic">{factor.description}</span>
                  </>
                ),
                value: isFigure(factor.score)
                  ? <span className={getScoreColor(factor.score)}>{factor.score.toFixed(0)}/100</span>
                  : <span className="text-muted-foreground">missing</span>,
              };
            })}
          />
        </div>
        {isTriple && tripleQuality.market != null && (
          <div className="pt-4 border-t border-border">
            <h4 className="font-semibold text-sm text-muted-foreground mb-3">
              Quality Score Comparison
            </h4>
            <div className="grid grid-cols-3 gap-3">
              <div
                className={`p-3 rounded-lg border-2 ${selectedPortfolio === "current" ? "border-series-current bg-series-current/10" : "border-border"}`}
              >
                <div className="text-xs text-muted-foreground mb-1">
                  Current
                </div>
                <div className={`text-lg font-bold text-series-current tabular`}>
                  {tripleQuality.current.composite_score.toFixed(0)}
                </div>
              </div>
              <div
                className={`p-3 rounded-lg border-2 ${selectedPortfolio === "weights" ? "border-series-weights bg-series-weights/10" : "border-border"}`}
              >
                <div className="text-xs text-muted-foreground mb-1">
                  Weights-Opt
                </div>
                <div className={`text-lg font-bold text-series-weights tabular`}>
                  {tripleQuality.weights.composite_score.toFixed(0)}
                </div>
              </div>
              <div
                className={`p-3 rounded-lg border-2 ${selectedPortfolio === "market" ? "border-series-market bg-series-market/10" : "border-border"}`}
              >
                <div className="text-xs text-muted-foreground mb-1">
                  Market-Opt
                </div>
                <div className={`text-lg font-bold text-series-market tabular`}>
                  {tripleQuality.market.composite_score.toFixed(0)}
                </div>
              </div>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
};

// ---------------------------------------------------------------------------
// Monte Carlo Card (with internal state for visibility and scenario selection)
// ---------------------------------------------------------------------------

export const MonteCarloCard = ({
  monteCarloData,
  capital,
  selectedPortfolio,
  isTriple,
}: {
  capital: number;
  monteCarloData: {
    current: MonteCarloResult;
    weights: MonteCarloResult;
    market?: MonteCarloResult | null;
  };
  selectedPortfolio: "current" | "weights" | "market";
  isTriple: boolean;
}) => {
  const { theme } = useTheme();
  const chartTheme = getChartTheme(theme);
  const [returnScenarioVisibility, setReturnScenarioVisibility] = useState({
    current: true,
    weights: true,
    market: true,
  });
  const [selectedReturnScenario, setSelectedReturnScenario] = useState<
    string | null
  >(null);

  const selectedMonteCarlo =
    selectedPortfolio === "current"
      ? monteCarloData.current
      : selectedPortfolio === "weights"
        ? monteCarloData.weights
        : monteCarloData.market;

  const complete = (result: MonteCarloResult | null | undefined) =>
    ["p5", "p25", "p50", "p75", "p95"].every((key) =>
      isFigure(result?.percentiles?.[key as "p5"]),
    ) &&
    isFigure(result?.probability_positive) &&
    isFigure(result?.probability_loss_thresholds?.loss_10pct) &&
    isFigure(result?.probability_loss_thresholds?.loss_20pct);
  if (
    !complete(selectedMonteCarlo) ||
    !complete(monteCarloData.current) ||
    !complete(monteCarloData.weights)
  ) {
    return (
      <Card>
        <CardContent className="py-6 text-sm text-muted-foreground">
          The simulation could not be calculated, so no outcomes are shown.
        </CardContent>
      </Card>
    );
  }

  const selectedLabel = isTriple
    ? selectedPortfolio === "current"
      ? "Current Portfolio"
      : selectedPortfolio === "weights"
        ? "Weights-Optimized"
        : "Market-Optimized"
    : selectedPortfolio === "current"
      ? "Current Portfolio"
      : "Optimized Portfolio";

  const selectedColor = isTriple
    ? selectedPortfolio === "current"
      ? "red"
      : selectedPortfolio === "weights"
        ? "blue"
        : "green"
    : selectedPortfolio === "current"
      ? "red"
      : "green";

  // Portfolio identities (D1): red = current, blue = weights, green = market keys
  const selectedStroke =
    selectedColor === "red"
      ? portfolioIdentity.current.color
      : selectedColor === "blue"
        ? portfolioIdentity.weights.color
        : portfolioIdentity.market.color;

  const var95 = selectedMonteCarlo.percentiles?.p5;
  const expectedReturn = selectedMonteCarlo.percentiles?.p50;
  const bestCase = selectedMonteCarlo.percentiles?.p95;

  const tripleMonteCarlo = monteCarloData;

  let allData: Array<{ return_pct: number }> = [];
  if (isTriple) {
    if (
      returnScenarioVisibility.current &&
      tripleMonteCarlo.current.histogram_data
    ) {
      allData = allData.concat(tripleMonteCarlo.current.histogram_data);
    }
    if (
      returnScenarioVisibility.weights &&
      tripleMonteCarlo.weights.histogram_data
    ) {
      allData = allData.concat(tripleMonteCarlo.weights.histogram_data);
    }
    if (
      returnScenarioVisibility.market &&
      tripleMonteCarlo.market?.histogram_data
    ) {
      allData = allData.concat(tripleMonteCarlo.market.histogram_data);
    }
  } else {
    allData = selectedMonteCarlo.histogram_data || [];
  }
  const tripleChartData = isTriple
    ? mergeHistograms({
        current: returnScenarioVisibility.current ? tripleMonteCarlo.current.histogram_data : undefined,
        weights: returnScenarioVisibility.weights ? tripleMonteCarlo.weights.histogram_data : undefined,
        market: returnScenarioVisibility.market ? tripleMonteCarlo.market?.histogram_data : undefined,
      })
    : undefined;
  const minReturn =
    allData.length > 0 ? Math.min(...allData.map((d) => d.return_pct)) : 0;
  const maxReturn =
    allData.length > 0 ? Math.max(...allData.map((d) => d.return_pct)) : 100;

  const toggleVisibility = (portfolio: "current" | "weights" | "market") => {
    setReturnScenarioVisibility((prev) => ({
      ...prev,
      [portfolio]: !prev[portfolio],
    }));
  };

  return (
    <Card className="border-2 border-info/30">
      <CardHeader>
        <CardTitle className="text-lg flex items-center gap-2">
          <Activity className={`h-5 w-5 ${colors.info}`} />
          Monte Carlo Risk Analysis
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          {selectedMonteCarlo.parameters?.num_simulations?.toLocaleString() ||
            "10,000"}{" "}
          simulations projecting{" "}
          {(selectedMonteCarlo.parameters?.time_horizon_years ?? 1) === 1
            ? "1-year"
            : `${selectedMonteCarlo.parameters?.time_horizon_years} year`}{" "}
          return distribution
        </p>
        {selectedMonteCarlo.parameters && (
          <p className="text-xs text-muted-foreground mt-1">
            Assumptions: average yearly return{" "}
            {(selectedMonteCarlo.parameters.expected_return * 100).toFixed(1)}%,
            volatility {(selectedMonteCarlo.parameters.risk * 100).toFixed(1)}%
          </p>
        )}
      </CardHeader>
      <CardContent className="space-y-6">
        {/* Return distribution comparison: same standard as Analysis tab (PortfolioOptimization) */}
        {isTriple &&
        tripleMonteCarlo.current?.percentiles != null &&
        tripleMonteCarlo.weights?.percentiles != null ? (
          <>
            <div className="text-sm font-medium text-muted-foreground mb-2">
              Return distribution comparison (5th, 50th, 95th percentiles)
            </div>
            <DataTable
              caption="Return distribution comparison by portfolio"
              minWidth={420}
              columns={[
                { key: "pct", header: "Percentile" },
                { key: "current", align: "center", header: <span className="inline-flex items-center gap-1.5"><SeriesMarker shape={portfolioIdentity.current.shape} color={portfolioIdentity.current.color} size={10} />Current</span> },
                { key: "weights", align: "center", header: <span className="inline-flex items-center gap-1.5"><SeriesMarker shape={portfolioIdentity.weights.shape} color={portfolioIdentity.weights.color} size={10} />Weights-Opt</span> },
                ...(tripleMonteCarlo.market?.percentiles != null
                  ? [{ key: "market", align: "center" as const, header: <span className="inline-flex items-center gap-1.5"><SeriesMarker shape={portfolioIdentity.market.shape} color={portfolioIdentity.market.color} size={10} />Market-Opt</span> }]
                  : []),
              ]}
              rows={[
              {
                key: "p5",
                cells: {
                  pct: (
                    <>
                    5th (worst 5%)

                    </>
                  ),
                  current: (
                    <>
                    {(
                      tripleMonteCarlo.current.percentiles?.p5 * 100
                    ).toFixed(1)}
                    %

                    </>
                  ),
                  weights: (
                    <>
                    {(
                      tripleMonteCarlo.weights.percentiles?.p5 * 100
                    ).toFixed(1)}
                    %

                    </>
                  ),
                  market: tripleMonteCarlo.market?.percentiles != null ? (
                    <>
                    {(
                      tripleMonteCarlo.market.percentiles?.p5 * 100
                    ).toFixed(1)}
                    %

                    </>
                  ) : null,
                },
              },
              {
                key: "p50",
                cells: {
                  pct: (
                    <>
                    50th (median)
                    </>
                  ),
                  current: (
                    <>
                    {(
                      tripleMonteCarlo.current.percentiles?.p50 * 100
                    ).toFixed(1)}
                    %

                    </>
                  ),
                  weights: (
                    <>
                    {(
                      tripleMonteCarlo.weights.percentiles?.p50 * 100
                    ).toFixed(1)}
                    %

                    </>
                  ),
                  market: tripleMonteCarlo.market?.percentiles != null ? (
                    <>
                    {(
                      tripleMonteCarlo.market.percentiles?.p50 * 100
                    ).toFixed(1)}
                    %

                    </>
                  ) : null,
                },
              },
              {
                key: "p95",
                cells: {
                  pct: (
                    <>
                    95th (best 5%)

                    </>
                  ),
                  current: (
                    <>
                    {(
                      tripleMonteCarlo.current.percentiles?.p95 * 100
                    ).toFixed(1)}
                    %

                    </>
                  ),
                  weights: (
                    <>
                    {(
                      tripleMonteCarlo.weights.percentiles?.p95 * 100
                    ).toFixed(1)}
                    %

                    </>
                  ),
                  market: tripleMonteCarlo.market?.percentiles != null ? (
                    <>
                    {(
                      tripleMonteCarlo.market.percentiles?.p95 * 100
                    ).toFixed(1)}
                    %

                    </>
                  ) : null,
                },
              },
              ]}
            />
          </>
        ) : (
          <PercentileStrip
            ariaLabel="Simulated return percentiles"
            color="hsl(var(--primary))"
            points={[
              { key: "p5", label: "5th percentile (worst 5%)", value: var95 * 100, caption: "Worst 5% of simulated outcomes" },
              { key: "p50", label: "Median (50th percentile)", value: expectedReturn * 100, caption: "Center of simulated outcomes" },
              { key: "p95", label: "95th percentile (best 5%)", value: bestCase * 100, caption: "Optimistic scenario" },
            ]}
          />
        )}

        {/* Return Scenarios + explanation: consolidated above chart for better demo */}
        <div className="rounded-lg border border-border bg-muted/20 dark:bg-muted/10 p-4 space-y-3">
          <div className="text-sm font-medium text-foreground">
            Return Scenarios
          </div>
          <p className="text-xs text-muted-foreground">
            5th = worst 5% of outcomes, 50th = median, 95th = best 5%. Click a
            percentile below to show it for all portfolio distributions in the
            chart. Expand &quot;How to read this&quot; for an
            example with your amount.
          </p>
          <PercentileStrip
            ariaLabel="Return scenarios: show a percentile for all portfolios in the chart"
            color="hsl(var(--primary))"
            points={(["p5", "p25", "p50", "p75", "p95"] as const).map((key) => ({
              key,
              label: ({ p5: "5th", p25: "25th", p50: "50th", p75: "75th", p95: "95th" })[key],
              value: selectedMonteCarlo.percentiles?.[key] * 100,
            }))}
            selectedKey={selectedReturnScenario}
            onSelect={(key) =>
              setSelectedReturnScenario(
                selectedReturnScenario === key ? null : (key as "p5" | "p25" | "p50" | "p75" | "p95"),
              )
            }
          />
          {selectedReturnScenario &&
            (() => {
              const scenarioKey = selectedReturnScenario as
                | "p5"
                | "p25"
                | "p50"
                | "p75"
                | "p95";
              if (isTriple) {
                const parts: Array<{
                  label: string;
                  value: number;
                  color: string;
                }> = [];
                if (returnScenarioVisibility.current) {
                  const v =
                    tripleMonteCarlo.current?.percentiles?.[scenarioKey];
                  if (v !== undefined)
                    parts.push({
                      label: "Current",
                      value: v,
                      color: "hsl(var(--loss))",
                    });
                }
                if (returnScenarioVisibility.weights) {
                  const v =
                    tripleMonteCarlo.weights?.percentiles?.[scenarioKey];
                  if (v !== undefined)
                    parts.push({
                      label: "Weights-Opt",
                      value: v,
                      color: "hsl(var(--info))",
                    });
                }
                if (
                  returnScenarioVisibility.market &&
                  tripleMonteCarlo.market
                ) {
                  const v = tripleMonteCarlo.market?.percentiles?.[scenarioKey];
                  if (v !== undefined)
                    parts.push({
                      label: "Market-Opt",
                      value: v,
                      color: "hsl(var(--gain))",
                    });
                }
                if (parts.length === 0) return null;
                return (
                  <div className="flex flex-wrap gap-3 justify-center text-xs pt-2 border-t border-border/50">
                    {parts.map(({ label, value, color }) => (
                      <span key={label} className="flex items-center gap-1.5">
                        <span
                          className="w-2 h-2 rounded-full flex-shrink-0"
                          style={{ backgroundColor: color }}
                        />
                        <span className="text-muted-foreground">{label}:</span>
                        <span className="font-medium">
                          {(value * 100).toFixed(1)}%
                        </span>
                      </span>
                    ))}
                  </div>
                );
              }
              const v = selectedMonteCarlo.percentiles?.[scenarioKey];
              if (v === undefined) return null;
              return (
                <div className="flex flex-wrap gap-3 justify-center text-xs pt-2 border-t border-border/50">
                  <span className="flex items-center gap-1.5">
                    <span
                      className="w-2 h-2 rounded-full flex-shrink-0"
                      style={{ backgroundColor: selectedStroke }}
                    />
                    <span className="font-medium">{(v * 100).toFixed(1)}%</span>
                  </span>
                </div>
              );
            })()}
        </div>

        <div className="space-y-2">
          <div className="text-sm font-medium text-muted-foreground">
            Return Distribution
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={isTriple ? tripleChartData : selectedMonteCarlo.histogram_data}
                margin={{ top: 10, right: 20, bottom: 30, left: 10 }}
              >
                <defs>
                  <linearGradient
                    id="fa-colorGradient-red"
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                  >
                    <stop offset="5%" stopColor={portfolioIdentity.current.color} stopOpacity={0.45} />
                    <stop offset="95%" stopColor={portfolioIdentity.current.color} stopOpacity={0.05} />
                  </linearGradient>
                  <linearGradient
                    id="fa-colorGradient-blue"
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                  >
                    <stop offset="5%" stopColor={portfolioIdentity.weights.color} stopOpacity={0.45} />
                    <stop offset="95%" stopColor={portfolioIdentity.weights.color} stopOpacity={0.05} />
                  </linearGradient>
                  <linearGradient
                    id="fa-colorGradient-green"
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                  >
                    <stop offset="5%" stopColor={portfolioIdentity.market.color} stopOpacity={0.45} />
                    <stop offset="95%" stopColor={portfolioIdentity.market.color} stopOpacity={0.05} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.grid} />
                <XAxis
                  dataKey="return_pct"
                  type="number"
                  domain={[minReturn, maxReturn]}
                  tickFormatter={(value: number) => `${value.toFixed(0)}%`}
                  tick={{ fontSize: 10 }}
                  label={{
                    value: "Return (%)",
                    position: "bottom",
                    offset: 15,
                    fontSize: 11,
                  }}
                />
                <YAxis
                  tick={{ fontSize: 10 }}
                  tickFormatter={(value: number) => `${value.toFixed(0)}%`}
                  label={{
                    value: "Frequency (%)",
                    angle: -90,
                    position: "insideLeft",
                    offset: 5,
                    fontSize: 11,
                  }}
                />
                <RechartsTooltip
                  {...getRechartsTooltipProps(theme)}
                  content={({ active, payload, label }) => {
                    if (!active || !payload?.length) return null;
                    const returnLabel =
                      typeof label === "number"
                        ? `Return: ${Number(label).toFixed(1)}%`
                        : `Return: ${label}%`;
                    const nameToColor: Record<string, string> = {
                      "Current Portfolio": portfolioIdentity.current.color,
                      "Weights-Optimized": portfolioIdentity.weights.color,
                      "Market-Optimized": portfolioIdentity.market.color,
                    };
                    return (
                      <div className="rounded-lg border border-border bg-popover text-popover-foreground shadow-md p-3 text-xs min-w-[180px]">
                        <p className="font-semibold border-b border-border pb-2 mb-2">
                          {returnLabel}
                        </p>
                        <div className="space-y-1.5">
                          {payload.map(
                            (entry) =>
                              entry.value != null && (
                                <div
                                  key={entry.name}
                                  className="flex items-center gap-2"
                                >
                                  <span
                                    className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                                    style={{
                                      backgroundColor:
                                        nameToColor[entry.name as string] ??
                                        entry.color ??
                                        "hsl(var(--chart-axis))",
                                    }}
                                  />
                                  <span className="text-muted-foreground truncate">
                                    {entry.name}
                                  </span>
                                  <span className="font-medium ml-auto">
                                    {Number(entry.value).toFixed(1)}%
                                  </span>
                                </div>
                              ),
                          )}
                        </div>
                      </div>
                    );
                  }}
                />
                <Legend verticalAlign="top" height={36} />
                {isTriple &&
                  returnScenarioVisibility.current &&
                  tripleMonteCarlo.current.histogram_data && (
                    <Area
                      type="monotone"
                      dataKey="current"
                      name="Current Portfolio"
                      stroke={portfolioIdentity.current.color}
                      strokeWidth={2}
                      fill="url(#fa-colorGradient-red)"
                      connectNulls
                      activeDot={{ r: 4, strokeWidth: 2, stroke: "hsl(var(--card))" }}
                    />
                  )}
                {isTriple &&
                  returnScenarioVisibility.weights &&
                  tripleMonteCarlo.weights.histogram_data && (
                    <Area
                      type="monotone"
                      dataKey="weights"
                      name="Weights-Optimized"
                      stroke={portfolioIdentity.weights.color}
                      strokeWidth={2}
                      fill="url(#fa-colorGradient-blue)"
                      connectNulls
                      activeDot={{ r: 4, strokeWidth: 2, stroke: "hsl(var(--card))" }}
                    />
                  )}
                {isTriple &&
                  returnScenarioVisibility.market &&
                  tripleMonteCarlo.market?.histogram_data && (
                    <Area
                      type="monotone"
                      dataKey="market"
                      name="Market-Optimized"
                      stroke={portfolioIdentity.market.color}
                      strokeWidth={2}
                      fill="url(#fa-colorGradient-green)"
                      connectNulls
                      activeDot={{ r: 4, strokeWidth: 2, stroke: "hsl(var(--card))" }}
                    />
                  )}
                {!isTriple && selectedMonteCarlo.histogram_data && (
                  <Area
                    type="monotone"
                    dataKey="frequency"
                    name={selectedLabel}
                    stroke={selectedStroke}
                    strokeWidth={2}
                    fill={
                      selectedColor === "red"
                        ? "url(#fa-colorGradient-red)"
                        : selectedColor === "blue"
                          ? "url(#fa-colorGradient-blue)"
                          : "url(#fa-colorGradient-green)"
                    }
                    activeDot={false}
                  />
                )}
                {selectedReturnScenario &&
                  (() => {
                    const key = selectedReturnScenario as
                      | "p5"
                      | "p25"
                      | "p50"
                      | "p75"
                      | "p95";
                    const lines: JSX.Element[] = [];
                    if (isTriple) {
                      if (
                        returnScenarioVisibility.current &&
                        tripleMonteCarlo.current?.percentiles?.[key] != null
                      ) {
                        lines.push(
                          <ReferenceLine
                            key="current"
                            x={
                              tripleMonteCarlo.current.percentiles[key] *
                              100
                            }
                            stroke="hsl(var(--loss))"
                            strokeWidth={2}
                            strokeDasharray="5 5"
                          />,
                        );
                      }
                      if (
                        returnScenarioVisibility.weights &&
                        tripleMonteCarlo.weights?.percentiles?.[key] != null
                      ) {
                        lines.push(
                          <ReferenceLine
                            key="weights"
                            x={
                              tripleMonteCarlo.weights.percentiles[key] *
                              100
                            }
                            stroke="hsl(var(--info))"
                            strokeWidth={2}
                            strokeDasharray="5 5"
                          />,
                        );
                      }
                      if (
                        returnScenarioVisibility.market &&
                        tripleMonteCarlo.market?.percentiles?.[key] != null
                      ) {
                        lines.push(
                          <ReferenceLine
                            key="market"
                            x={
                              tripleMonteCarlo.market.percentiles[key] *
                              100
                            }
                            stroke="hsl(var(--gain))"
                            strokeWidth={2}
                            strokeDasharray="5 5"
                          />,
                        );
                      }
                    } else if (selectedMonteCarlo.percentiles?.[key] != null) {
                      lines.push(
                        <ReferenceLine
                          key="single"
                          x={selectedMonteCarlo.percentiles[key] * 100}
                          stroke={selectedStroke}
                          strokeWidth={2}
                          strokeDasharray="5 5"
                        />,
                      );
                    }
                    return lines;
                  })()}
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <p className="text-xs text-muted-foreground">
            Based on a simplified normal-distribution model; real returns can
            have fatter tails.
          </p>
          <Collapsible className="group mt-2 rounded-md border border-border">
            <CollapsibleTrigger className="flex w-full items-center justify-between px-3 py-2 text-left text-xs font-medium hover:bg-muted/50">
              <span className="flex items-center gap-2">
                <BookOpen className="h-3.5 w-3.5" /> How to read this
              </span>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 transition-transform duration-200 group-data-[state=open]:rotate-180" />
            </CollapsibleTrigger>
            <CollapsibleContent>
              <div className="border-t border-border bg-muted/20 px-3 py-2 text-xs text-muted-foreground space-y-2">
                <p>
                  <strong className="text-foreground">
                    What this simulation shows:
                  </strong>{" "}
                  The chart shows a range of possible{" "}
                  {selectedMonteCarlo.parameters?.time_horizon_years === 1
                    ? "1-year"
                    : `${selectedMonteCarlo.parameters?.time_horizon_years}-year`}{" "}
                  returns based on{" "}
                  {(
                    selectedMonteCarlo.parameters?.num_simulations ?? 10000
                  ).toLocaleString()}{" "}
                  simulations. Outcomes are hypothetical, not forecasts.
                </p>
                <p>
                  <strong className="text-foreground">How to interpret:</strong>{" "}
                  Each area is the share of simulations in that return range.
                  5% of the simulations ended below the 5th percentile. These
                  illustrate uncertainty under the model.
                </p>
                {isTriple && (
                  <>
                    <p>
                      <strong className="text-foreground">
                        Why the distributions differ:
                      </strong>{" "}
                      Each portfolio has a different mix of average return and
                      risk (volatility). Current Portfolio uses your actual
                      holdings; Weights-Optimized adjusts weights within your
                      chosen assets; Market-Optimized uses a different asset
                      mix. A curve shifted right means a higher return; a
                      wider curve means more volatility and a wider range of
                      outcomes.
                    </p>
                    <p>
                      <strong className="text-foreground">
                        How to compare them:
                      </strong>{" "}
                      Compare the 5th percentile (downside) and the median to
                      see trade-offs: one portfolio may have higher average
                      return but worse downside, or the opposite. Use this to
                      see whether optimization improves the return, reduces
                      risk, or both, relative to your current portfolio.
                    </p>
                  </>
                )}
                <p>
                  <strong className="text-foreground">Example:</strong> Using{" "}
                  {formatSEK(capital)} and the 5th percentile (worst 5% of outcomes) for
                  each portfolio:
                </p>
                {isTriple
                  ? (() => {
                      const rows = [
                        {
                          label: "Current portfolio",
                          p5: tripleMonteCarlo.current?.percentiles?.p5,
                        },
                        {
                          label: "Weights-Optimized",
                          p5: tripleMonteCarlo.weights?.percentiles?.p5,
                        },
                        {
                          label: "Market-Optimized",
                          p5: tripleMonteCarlo.market?.percentiles?.p5,
                        },
                      ].filter((r) => r.p5 !== undefined) as Array<{
                        label: string;
                        p5: number;
                      }>;
                      if (rows.length === 0) {
                        const p5 = selectedMonteCarlo.percentiles?.p5;
                        const isLoss = p5 < 0;
                        const cap = capital;
                        return (
                          <p>
                            {isLoss
                              ? `If your portfolio is ${formatSEK(cap)} and the 5th percentile is ${(p5 * 100).toFixed(1)}%, in about 1 in 20 runs you could see a loss of ${formatSEK(Math.round(cap * Math.abs(p5)))} or more.`
                              : `If your portfolio is ${formatSEK(cap)} and the 5th percentile is ${(p5 * 100).toFixed(1)}%, the worst 5% of outcomes still have a gain (no loss); the downside is a return of ${(p5 * 100).toFixed(1)}%.`}
                          </p>
                        );
                      }
                      return (
                        <ul className="list-disc list-inside space-y-1 mt-1">
                          {rows.map(({ label, p5 }) => {
                            const isLoss = p5 < 0;
                            const cap = capital;
                            return (
                              <li key={label}>
                                <strong className="text-foreground">
                                  {label}:
                                </strong>{" "}
                                {isLoss
                                  ? `5th percentile ${(p5 * 100).toFixed(1)}%. In about 1 in 20 runs you could see a loss of ${formatSEK(Math.round(cap * Math.abs(p5)))} or more.`
                                  : `5th percentile ${(p5 * 100).toFixed(1)}%. In the worst 5% of outcomes you would still have a gain (no loss); the downside is a return of ${(p5 * 100).toFixed(1)}%.`}
                              </li>
                            );
                          })}
                        </ul>
                      );
                    })()
                  : (() => {
                      const p5 = selectedMonteCarlo.percentiles?.p5;
                      const isLoss = p5 < 0;
                      const cap = capital;
                      return (
                        <p>
                          {isLoss
                            ? `If your portfolio is ${formatSEK(cap)} and the 5th percentile is ${(p5 * 100).toFixed(1)}%, in about 1 in 20 runs you could see a loss of ${formatSEK(Math.round(cap * Math.abs(p5)))} or more.`
                            : `If your portfolio is ${formatSEK(cap)} and the 5th percentile is ${(p5 * 100).toFixed(1)}%, the worst 5% of outcomes still have a gain (no loss); the downside is a return of ${(p5 * 100).toFixed(1)}%.`}
                        </p>
                      );
                    })()}
              </div>
            </CollapsibleContent>
          </Collapsible>
        </div>

        {isTriple && (
          <div className="flex flex-wrap gap-2 justify-center border-b pb-3">
            <button
              type="button"
              onClick={() => toggleVisibility("current")}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-md border text-xs transition-all ${
                returnScenarioVisibility.current
                  ? "border-series-current/40 bg-series-current/10 hover:bg-series-current/20"
                  : "border-border bg-muted opacity-50"
              }`}
              title={
                returnScenarioVisibility.current
                  ? "Hide Current Portfolio"
                  : "Show Current Portfolio"
              }
            >
              {returnScenarioVisibility.current ? (
                <Eye className="h-4 w-4 text-series-current" />
              ) : (
                <EyeOff className="h-4 w-4 text-muted-foreground" />
              )}
              <div className="w-3 h-3 rounded-full bg-series-current" />
              <span className="font-medium text-series-current">Current</span>
            </button>
            <button
              type="button"
              onClick={() => toggleVisibility("weights")}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-md border text-xs transition-all ${
                returnScenarioVisibility.weights
                  ? "border-series-weights/40 bg-series-weights/10 hover:bg-series-weights/20"
                  : "border-border bg-muted opacity-50"
              }`}
              title={
                returnScenarioVisibility.weights
                  ? "Hide Weights-Optimized"
                  : "Show Weights-Optimized"
              }
            >
              {returnScenarioVisibility.weights ? (
                <Eye className="h-4 w-4 text-series-weights" />
              ) : (
                <EyeOff className="h-4 w-4 text-muted-foreground" />
              )}
              <div className="w-3 h-3 rounded-full bg-series-weights" />
              <span className="font-medium text-series-weights">Weights-Opt</span>
            </button>
            {tripleMonteCarlo.market && (
              <button
                type="button"
                onClick={() => toggleVisibility("market")}
                className={`flex items-center gap-2 px-3 py-1.5 rounded-md border text-xs transition-all ${
                  returnScenarioVisibility.market
                    ? "border-series-market/40 bg-series-market/10 hover:bg-series-market/15"
                    : "border-border bg-muted opacity-50"
                }`}
                title={
                  returnScenarioVisibility.market
                    ? "Hide Market-Optimized"
                    : "Show Market-Optimized"
                }
              >
                {returnScenarioVisibility.market ? (
                  <Eye className="h-4 w-4 text-series-market" />
                ) : (
                  <EyeOff className="h-4 w-4 text-muted-foreground" />
                )}
                <div className="w-3 h-3 rounded-full bg-series-market" />
                <span className="font-medium text-series-market">Market-Opt</span>
              </button>
            )}
          </div>
        )}

        <div className="space-y-3">
          <div className="text-sm font-medium text-muted-foreground flex items-center gap-1">
            Loss Probability Scenarios
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Info className="h-3 w-3 text-muted-foreground cursor-help" />
                </TooltipTrigger>
                <TooltipContent side="bottom" className="max-w-xs">
                  Probability of portfolio losses exceeding thresholds over 1
                  year (Monte Carlo).
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="p-3 rounded-lg bg-loss/10 border border-loss/30">
              <div className="text-xs font-medium text-loss mb-2">
                10% Loss Threshold
              </div>
              <div className="text-2xl font-bold text-loss">
                {selectedMonteCarlo.probability_loss_thresholds.loss_10pct.toFixed(1)}
                %
              </div>
              <div className="text-xs text-loss mt-1">
                Probability of 10%+ loss
              </div>
            </div>
            <div className="p-3 rounded-lg bg-loss/10 border border-loss/30">
              <div className="text-xs font-medium text-loss mb-2">
                20% Loss Threshold
              </div>
              <div className="text-2xl font-bold text-loss">
                {selectedMonteCarlo.probability_loss_thresholds.loss_20pct.toFixed(1)}
                %
              </div>
              <div className="text-xs text-loss mt-1">
                Probability of 20%+ loss
              </div>
            </div>
          </div>
        </div>

        <div className="p-4 rounded-lg bg-primary/10 border border-primary/30">
          <div className="flex items-start gap-3">
            <Info className="h-5 w-5 text-info mt-0.5 flex-shrink-0" />
            <div className="flex-1">
              <div className="font-medium text-info mb-2">
                Risk Assessment
              </div>
              <div className="text-sm text-info space-y-1">
                <p>
                  • Probability of positive returns:{" "}
                  <span className="font-semibold">
                    {selectedMonteCarlo.probability_positive.toFixed(1)}%
                  </span>
                </p>
                <p>
                  • Half of the simulated outcomes:{" "}
                  <span className="font-semibold">
                    {(selectedMonteCarlo.percentiles?.p25 * 100).toFixed(
                      1,
                    )}
                    %
                  </span>{" "}
                  to{" "}
                  <span className="font-semibold">
                    {(selectedMonteCarlo.percentiles?.p75 * 100).toFixed(
                      1,
                    )}
                    %
                  </span>
                </p>
                <p>
                  • 5th percentile return (worst 5% of outcomes):{" "}
                  <span className="font-semibold">
                    {(var95 * 100).toFixed(1)}%
                  </span>
                </p>
              </div>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
};
