/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * 5-Year Projection with Tax Drag and Monte Carlo Confidence Bands
 *
 * Features:
 * - Monte Carlo simulation with GBM (Geometric Brownian Motion)
 * - Confidence bands showing probability ranges (p5-p95, p25-p75)
 * - Shock scenario selector for adverse market conditions
 * - Swedish tax (ISK/KF/AF) and transaction cost modeling
 *
 * X-axis: Year (0-5) or monthly resolution for smooth charts
 * Y-axis: Portfolio value in SEK with confidence bands
 */
import { formatSEK } from "@/lib/format";
import { readApiError } from "@/lib/portfolioMetrics";
import React, { useEffect, useState, useMemo } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  AreaChart,
  Area,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  ComposedChart,
  ReferenceLine,
} from "recharts";
import { Loader2, TrendingUp, Info, TrendingDown, Minus, AlertTriangle } from "lucide-react";
import {
  Tooltip as UITooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useTheme } from "@/hooks/useTheme";
import { getChartTheme } from "@/utils/chartThemes";
import { projection } from "@/lib/seriesColors";
import { getRechartsTooltipProps } from "@/utils/rechartsTooltipConfig";
import { LandscapeHint } from "@/components/ui/landscape-hint";
import { DataSourceAttribution } from "./DataSourceAttribution";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";

interface FiveYearProjectionChartProps {
  weights: Record<string, number>;
  capital: number;
  accountType: string | null;
  taxYear: number;
  courtageClass: string | null;
  expectedReturn: number;
  risk: number;
  rebalancingFrequency?: string;
  /** Receives the projection exactly as displayed (used by the PDF/CSV export) */
  onProjectionChange?: (
    projection: Record<string, unknown> | null,
    settings: { shockScenario: string | null; shockLabel: string | null },
  ) => void;
}

interface ProjectionDataPoint {
  year: number;
  time?: number; // For monthly resolution
  optimistic: number; // p75
  base: number; // p50
  pessimistic: number; // p25
  p5?: number;
  p10?: number;
  p90?: number;
  p95?: number;
  // For confidence band rendering (area between values)
  band_90?: number; // p95 - p5
  band_80?: number; // p90 - p10
  band_50?: number; // p75 - p25
}

interface ShockScenario {
  id: string;
  name: string;
  description: string;
  severity: string;
  duration_months: number;
  return_impact: string;
}

interface ProjectionResponse {
  years: number[];
  optimistic: number[];
  base: number[];
  pessimistic: number[];
  confidence_bands?: {
    p5: number[];
    p10: number[];
    p25: number[];
    p50: number[];
    p75: number[];
    p90: number[];
    p95: number[];
  };
  monthly_points?: number[];
  probability_loss?: number;
  probability_loss_20pct?: number;
  mode: string;
  shock_scenario?: string | null;
  /** Which years use tax rates that are not confirmed yet */
  tax_assumption?: string;
  statistics?: {
    mean_final: number;
    median_final: number;
    p5_final: number;
    p95_final: number;
  };
}

export const FiveYearProjectionChart: React.FC<FiveYearProjectionChartProps> = ({
  weights,
  capital,
  accountType,
  taxYear,
  courtageClass,
  expectedReturn,
  risk,
  rebalancingFrequency = "quarterly",
  onProjectionChange,
}) => {
  const { theme } = useTheme();
  const chartTheme = getChartTheme(theme);
  const optimisticColor = projection.optimistic;
  const medianColor = projection.realistic;
  const pessimisticColor = projection.pessimistic;
  const [data, setData] = useState<ProjectionDataPoint[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [projectionMode, setProjectionMode] = useState<string>("monte_carlo");
  const [probabilityLoss, setProbabilityLoss] = useState<number | null>(null);
  const [probabilityLoss20, setProbabilityLoss20] = useState<number | null>(null);
  const [taxAssumption, setTaxAssumption] = useState<string | null>(null);
  const [statistics, setStatistics] = useState<ProjectionResponse["statistics"] | null>(null);

  // Shock scenario state
  const [shockScenarios, setShockScenarios] = useState<ShockScenario[]>([]);
  const [selectedShock, setSelectedShock] = useState<string>("none");

  const canFetch = Boolean(
    accountType &&
    courtageClass &&
    capital > 0 &&
    Object.keys(weights).length > 0 &&
    typeof expectedReturn === "number" &&
    typeof risk === "number",
  );

  // Fetch available shock scenarios on mount
  useEffect(() => {
    fetch("/api/v1/portfolio/projection/shock-scenarios")
      .then((res) => res.json())
      .then((json) => {
        if (json.scenarios) {
          setShockScenarios(json.scenarios);
        }
      })
      .catch(() => {
        // Silently fail - shock scenarios are optional
      });
  }, []);

  // Fetch projection data
  useEffect(() => {
    if (!canFetch) {
      setData(null);
      return;
    }
    setLoading(true);
    setError(null);

    const requestBody: any = {
      weights,
      capital,
      accountType,
      taxYear,
      courtageClass,
      expectedReturn,
      risk,
      rebalancingFrequency,
      mode: "monte_carlo", // Always request Monte Carlo for confidence bands
    };

    // Add shock scenario if selected
    if (selectedShock && selectedShock !== "none") {
      requestBody.shockScenario = selectedShock;
    }

    fetch("/api/v1/portfolio/projection/five-year", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(requestBody),
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(await readApiError(res, "The projection could not be calculated."));
        return res.json();
      })
      .then((json: ProjectionResponse) => {
        const shock = selectedShock && selectedShock !== "none" ? selectedShock : null;
        onProjectionChange?.(json as unknown as Record<string, unknown>, {
          shockScenario: shock,
          shockLabel: shock ? shockScenarios.find((sc) => sc.id === shock)?.name ?? shock : null,
        });
        setProjectionMode(json.mode || "deterministic");
        setProbabilityLoss(json.probability_loss ?? null);
        setProbabilityLoss20(json.probability_loss_20pct ?? null);
        setStatistics(json.statistics ?? null);
        setTaxAssumption(json.tax_assumption ?? null);

        // Check if we have confidence bands (Monte Carlo mode)
        if (json.confidence_bands && json.monthly_points) {
          // Use monthly resolution for smooth charts
          const points: ProjectionDataPoint[] = json.monthly_points.map((time, i) => ({
            time,
            year: Math.floor(time),
            optimistic: json.confidence_bands!.p75[i] ?? 0,
            base: json.confidence_bands!.p50[i] ?? 0,
            pessimistic: json.confidence_bands!.p25[i] ?? 0,
            p5: json.confidence_bands!.p5[i] ?? 0,
            p10: json.confidence_bands!.p10[i] ?? 0,
            p90: json.confidence_bands!.p90[i] ?? 0,
            p95: json.confidence_bands!.p95[i] ?? 0,
          }));
          setData(points);
        } else {
          // Fallback to annual data (deterministic mode)
          const points: ProjectionDataPoint[] = json.years.map((year, i) => ({
            year,
            time: year,
            optimistic: json.optimistic[i] ?? 0,
            base: json.base[i] ?? 0,
            pessimistic: json.pessimistic[i] ?? 0,
          }));
          setData(points);
        }
      })
      .catch((e) => {
        setError(e.message || "Failed to load projection");
        setData(null);
      })
      .finally(() => setLoading(false));
  }, [
    canFetch,
    weights,
    capital,
    accountType,
    taxYear,
    courtageClass,
    expectedReturn,
    risk,
    rebalancingFrequency,
    selectedShock,
  ]);

  // Check if we have Monte Carlo confidence band data
  const hasConfidenceBands = useMemo(() => {
    return data && data.length > 0 && data[0].p5 !== undefined;
  }, [data]);

  if (!canFetch) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <TrendingUp className="h-4 w-4" />
            5-Year Projection with Tax Drag
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">
            Select account type and courtage class above to see 5-year
            projections with confidence bands and Swedish tax/costs.
          </p>
        </CardContent>
      </Card>
    );
  }

  if (loading) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <TrendingUp className="h-4 w-4" />
            5-Year Projection with Tax Drag
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex items-center gap-2 text-sm text-muted-foreground py-8">
            <Loader2 className="h-5 w-5 animate-spin" />
            Running Monte Carlo simulation...
          </div>
        </CardContent>
      </Card>
    );
  }

  if (error || !data || data.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <TrendingUp className="h-4 w-4" />
            5-Year Projection with Tax Drag
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-destructive">{error || "No projection data"}</p>
        </CardContent>
      </Card>
    );
  }

  // Y-axis formatter
  const formatSEKAxis = (value: number) =>
    value >= 1e6
      ? `${(value / 1e6).toFixed(1)}M`
      : value >= 1e3
        ? `${(value / 1e3).toFixed(0)}k`
        : value.toFixed(0);

  // Calculate summary metrics
  const initialValue = data[0]?.base || capital;
  const finalData = data[data.length - 1];
  const finalBaseValue = finalData?.base || capital;
  const finalOptimisticValue = finalData?.optimistic || capital;
  const finalPessimisticValue = finalData?.pessimistic || capital;
  const finalP5 = finalData?.p5 ?? finalPessimisticValue;
  const finalP95 = finalData?.p95 ?? finalOptimisticValue;

  const totalGrowthBase = finalBaseValue - initialValue;
  const totalGrowthPercentBase = (finalBaseValue / initialValue - 1) * 100;
  const annualizedReturnBase = (Math.pow(finalBaseValue / initialValue, 1 / 5) - 1) * 100;

  const totalGrowthPercentOptimistic = (finalOptimisticValue / initialValue - 1) * 100;
  const totalGrowthPercentPessimistic = (finalPessimisticValue / initialValue - 1) * 100;

  // Get selected shock scenario details
  const activeShock = shockScenarios.find((s) => s.id === selectedShock);

  // Custom tooltip with detailed breakdown (compact)
  const CustomTooltip = ({ active, payload, label }: any) => {
    if (!active || !payload || payload.length === 0) return null;

    const point = payload[0]?.payload as ProjectionDataPoint;
    const yearLabel = point?.time !== undefined ? `Year ${point.time.toFixed(1)}` : `Year ${label}`;

    return (
      <div className="space-y-0.5" style={{ maxWidth: "160px" }}>
        <p className="font-semibold text-xs">{yearLabel}</p>
        {point?.p95 !== undefined && (
          <div className="space-y-0.5 text-[10px]">
            <div className="flex justify-between gap-2">
              <span style={{ color: optimisticColor }}>95th:</span>
              <span className="font-medium">{formatSEKAxis(point.p95)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span style={{ color: medianColor }}>Median:</span>
              <span>{formatSEKAxis(point.base)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span style={{ color: pessimisticColor }}>5th:</span>
              <span className="font-medium">{formatSEKAxis(point.p5!)}</span>
            </div>
          </div>
        )}
        <div className="border-t border-border pt-1 mt-1 text-[10px] text-muted-foreground">
          Growth:{" "}
          <span style={{ color: point.base >= initialValue ? optimisticColor : pessimisticColor }}>
            {((point.base / initialValue - 1) * 100).toFixed(1)}%
          </span>
        </div>
      </div>
    );
  };

  return (
    <LandscapeHint storageKey="five-year-projection-landscape-hint">
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <TrendingUp className="h-4 w-4" />
            5-Year Projection (Tax & Cost Adjusted)
            {projectionMode === "monte_carlo" && (
              <Badge variant="outline" className="text-[10px] ml-2">
                Monte Carlo
              </Badge>
            )}
            <UITooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex cursor-help text-muted-foreground hover:text-foreground">
                  <Info className="h-4 w-4" />
                </span>
              </TooltipTrigger>
              <TooltipContent side="top" className="max-w-sm">
                <p className="font-semibold mb-2">Monte Carlo Projection</p>
                <div className="space-y-2 text-xs">
                  <p>
                    Based on <strong>5,000 simulated paths</strong> using Geometric
                    Brownian Motion (GBM) with your portfolio's expected return (
                    {(expectedReturn * 100).toFixed(1)}%) and volatility (
                    {(risk * 100).toFixed(1)}%).
                  </p>
                  <p>
                    <strong>Confidence Bands:</strong>
                  </p>
                  <ul className="list-disc ml-4">
                    <li>Dark band: 50% of outcomes (25th-75th percentile)</li>
                    <li>Medium band: 80% of outcomes (10th-90th percentile)</li>
                    <li>Light band: 90% of outcomes (5th-95th percentile)</li>
                  </ul>
                  <p className="text-muted-foreground italic mt-2">
                    All values are NET after Swedish taxes and transaction costs.
                  </p>
                </div>
              </TooltipContent>
            </UITooltip>
          </CardTitle>
          <p className="text-xs text-muted-foreground mt-1">
            {hasConfidenceBands
              ? "Shaded bands show probability ranges of possible outcomes"
              : "Three scenarios showing portfolio growth after taxes and costs"}
          </p>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Shock Scenario Selector */}
          {shockScenarios.length > 0 && (
            <div className="flex items-center gap-3">
              <span className="text-sm font-medium">Stress scenario:</span>
              <Select value={selectedShock} onValueChange={setSelectedShock}>
                <SelectTrigger className="w-[200px]">
                  <SelectValue placeholder="Select scenario" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No shock (base case)</SelectItem>
                  {shockScenarios.map((scenario) => (
                    <SelectItem key={scenario.id} value={scenario.id}>
                      {scenario.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {activeShock && (
                <Badge variant="destructive" className="text-xs">
                  <AlertTriangle className="h-3 w-3 mr-1" />
                  {activeShock.return_impact}
                </Badge>
              )}
            </div>
          )}

          {activeShock && (
            <Alert className="bg-warning/10 border-warning/30">
              <AlertTriangle className="h-4 w-4 text-warning" />
              <AlertDescription className="text-xs text-warning">
                <strong>{activeShock.name}:</strong> {activeShock.description}
                <br />
                Duration: {activeShock.duration_months} months | Severity:{" "}
                {activeShock.severity}
              </AlertDescription>
            </Alert>
          )}

          {/* Summary Cards: neutral surfaces; only the change carries direction (sign + color) */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {[
              {
                label: hasConfidenceBands ? "75th Percentile" : "Optimistic",
                icon: TrendingUp,
                value: finalOptimisticValue,
                growth: totalGrowthPercentOptimistic,
                suffix: "over 5 years",
              },
              {
                label: hasConfidenceBands ? "Median (50th)" : "Base Scenario",
                icon: Minus,
                value: finalBaseValue,
                growth: totalGrowthPercentBase,
                suffix: `(${annualizedReturnBase.toFixed(1)}%/yr)`,
                emphasis: true,
              },
              {
                label: hasConfidenceBands ? "25th Percentile" : "Pessimistic",
                icon: TrendingDown,
                value: finalPessimisticValue,
                growth: totalGrowthPercentPessimistic,
                suffix: "over 5 years",
              },
            ].map(({ label, icon: Icon, value, growth, suffix, emphasis }) => (
              <Card key={label} className={emphasis ? "border-primary/40" : undefined}>
                <CardContent className="pt-4 pb-3">
                  <div className="flex items-center gap-1.5 mb-1">
                    <Icon className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                    <p className="text-xs font-medium text-muted-foreground">{label}</p>
                  </div>
                  <p className="tabular text-xl font-semibold text-foreground">{formatSEK(value)}</p>
                  <p className={`tabular text-xs mt-0.5 ${growth >= 0 ? "text-gain" : "text-loss"}`}>
                    {growth >= 0 ? "+" : "\u2212"}
                    {Math.abs(growth).toFixed(1)}% {suffix}
                  </p>
                </CardContent>
              </Card>
            ))}
          </div>

          {/* Probability metrics (Monte Carlo only) */}
          {probabilityLoss !== null && (
            <div className="flex flex-wrap gap-4 text-sm">
              <div className="flex items-center gap-2">
                <span className="text-muted-foreground">Probability of loss:</span>
                <Badge variant={probabilityLoss > 30 ? "destructive" : "outline"}>
                  {probabilityLoss.toFixed(0)}%
                </Badge>
              </div>
              {probabilityLoss20 !== null && probabilityLoss20 > 0 && (
                <div className="flex items-center gap-2">
                  <span className="text-muted-foreground">Probability of 20%+ loss:</span>
                  <Badge variant={probabilityLoss20 > 10 ? "destructive" : "outline"}>
                    {probabilityLoss20.toFixed(0)}%
                  </Badge>
                </div>
              )}
              {statistics?.p5_final && (
                <div className="flex items-center gap-2">
                  <span className="text-muted-foreground">5th percentile (worst case):</span>
                  <span className="font-medium">
                    {formatSEK(statistics.p5_final)}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Chart */}
          <div className="h-80 w-full">
            <ResponsiveContainer width="100%" height="100%">
              {hasConfidenceBands ? (
                <ComposedChart
                  data={data}
                  margin={{ top: 8, right: 16, left: 8, bottom: 8 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.grid} />
                  <XAxis
                    dataKey="time"
                    type="number"
                    domain={[0, 5]}
                    ticks={[0, 1, 2, 3, 4, 5]}
                    tick={{ fontSize: 11 }}
                    tickFormatter={(v) => `Year ${v}`}
                    label={{
                      value: "Time Horizon",
                      position: "insideBottom",
                      offset: -4,
                      style: { fontSize: 11 },
                    }}
                  />
                  <YAxis
                    tick={{ fontSize: 10 }}
                    tickFormatter={formatSEKAxis}
                    domain={["auto", "auto"]}
                    label={{
                      value: "Portfolio Value (SEK)",
                      angle: -90,
                      position: "insideLeft",
                      style: { fontSize: 11 },
                    }}
                  />
                  <Tooltip content={<CustomTooltip />} {...getRechartsTooltipProps(theme)} />

                  {/* Reference line for initial capital */}
                  <ReferenceLine
                    y={capital}
                    stroke={chartTheme.axes.line}
                    strokeDasharray="3 3"
                    label={{ value: "Initial", position: "right", fontSize: 10 }}
                  />

                  {/* 90% confidence band (p5 to p95) - lightest */}
                  <Area
                    type="monotone"
                    dataKey="p5"
                    stackId="band90"
                    fill="transparent"
                    stroke="none"
                  />
                  <Area
                    type="monotone"
                    dataKey={(d: ProjectionDataPoint) => (d.p95 ?? 0) - (d.p5 ?? 0)}
                    stackId="band90"
                    fill={medianColor}
                    fillOpacity={0.08}
                    stroke="none"
                    name="90% range"
                  />

                  {/* 80% confidence band (p10 to p90) */}
                  <Area
                    type="monotone"
                    dataKey="p10"
                    stackId="band80"
                    fill="transparent"
                    stroke="none"
                  />
                  <Area
                    type="monotone"
                    dataKey={(d: ProjectionDataPoint) => (d.p90 ?? 0) - (d.p10 ?? 0)}
                    stackId="band80"
                    fill={medianColor}
                    fillOpacity={0.12}
                    stroke="none"
                    name="80% range"
                  />

                  {/* 50% confidence band (p25 to p75) - darkest */}
                  <Area
                    type="monotone"
                    dataKey="pessimistic"
                    stackId="band50"
                    fill="transparent"
                    stroke="none"
                  />
                  <Area
                    type="monotone"
                    dataKey={(d: ProjectionDataPoint) => d.optimistic - d.pessimistic}
                    stackId="band50"
                    fill={medianColor}
                    fillOpacity={0.2}
                    stroke="none"
                    name="50% range"
                  />

                  {/* Median line */}
                  <Line
                    type="monotone"
                    dataKey="base"
                    name="Median"
                    stroke={medianColor}
                    strokeWidth={2.5}
                    dot={false}
                  />

                  <Legend
                    wrapperStyle={{ fontSize: "11px", paddingTop: "10px" }}
                    formatter={(value) => {
                      if (value === "Median") return "Median (50th percentile)";
                      return value;
                    }}
                  />
                </ComposedChart>
              ) : (
                // Fallback to simple line chart for deterministic mode
                <LineChart
                  data={data}
                  margin={{ top: 8, right: 16, left: 8, bottom: 8 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.grid} />
                  <XAxis
                    dataKey="year"
                    tick={{ fontSize: 11 }}
                    label={{
                      value: "Year",
                      position: "insideBottom",
                      offset: -4,
                      style: { fontSize: 11 },
                    }}
                  />
                  <YAxis
                    tick={{ fontSize: 10 }}
                    tickFormatter={formatSEKAxis}
                    label={{
                      value: "Portfolio Value (SEK)",
                      angle: -90,
                      position: "insideLeft",
                      style: { fontSize: 11 },
                    }}
                  />
                  <Tooltip content={<CustomTooltip />} {...getRechartsTooltipProps(theme)} />
                  <Legend wrapperStyle={{ fontSize: "12px", paddingTop: "10px" }} />
                  <Line
                    type="monotone"
                    dataKey="optimistic"
                    name="Optimistic"
                    stroke={optimisticColor}
                    strokeWidth={2.5}
                    dot={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="base"
                    name="Base"
                    stroke={medianColor}
                    strokeWidth={3}
                    dot={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="pessimistic"
                    name="Pessimistic"
                    stroke={pessimisticColor}
                    strokeWidth={2.5}
                    dot={false}
                  />
                </LineChart>
              )}
            </ResponsiveContainer>
          </div>

          {/* Explanatory text */}
          <div className="text-xs text-muted-foreground space-y-2 border-t pt-3">
            {hasConfidenceBands ? (
              <>
                <p>
                  This chart uses <strong>Monte Carlo simulation</strong> (5,000 paths) to
                  show the range of possible portfolio values. The shaded bands represent
                  confidence intervals — the darker the shade, the more likely those
                  outcomes.
                </p>
                <p>
                  <strong>How to read:</strong> The solid line is the median (50%
                  chance of being above or below). There's a 90% chance your portfolio
                  will end up within the lightest band, and 50% chance within the darkest.
                </p>
              </>
            ) : (
              <p>
                This chart shows three deterministic scenarios based on your portfolio's
                expected return and volatility. The base scenario uses your expected return
                directly.
              </p>
            )}
            <p>
              <strong>Included costs:</strong>
            </p>
            <ul className="list-disc ml-5 space-y-0.5">
              <li>
                {accountType === "AF"
                  ? "AF: values shown as if sold at that date (30% tax on the gain). Tax on dividends and funds is not included."
                  : `Annual ${accountType} standard tax with the rates of each year from ${taxYear}`}
              </li>
              <li>One-time setup: courtage ({courtageClass} class) and 0.25% currency-exchange fee on foreign holdings</li>
              <li>Quarterly rebalancing costs</li>
            </ul>
            {taxAssumption && <p>{taxAssumption}</p>}
          </div>
          <DataSourceAttribution />
        </CardContent>
      </Card>
    </LandscapeHint>
  );
};
