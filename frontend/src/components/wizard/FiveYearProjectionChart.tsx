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
import React, { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Area,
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

/** One month: the values at each percentile of the simulated outcomes */
interface ProjectionDataPoint {
  time: number;
  p5: number;
  p10: number;
  p25: number;
  p50: number;
  p75: number;
  p90: number;
  p95: number;
}

interface ShockScenario {
  id: string;
  name: string;
  description: string;
  severity: string;
  duration_months: number;
  return_impact: string;
}

const BANDS = ["p5", "p10", "p25", "p50", "p75", "p90", "p95"] as const;

interface ProjectionResponse {
  confidence_bands: Record<(typeof BANDS)[number], number[]>;
  monthly_points: number[];
  probability_loss: number;
  probability_loss_20pct: number;
  /** Which years use tax rates that are not confirmed yet */
  tax_assumption: string;
  parameters: { num_simulations: number };
}

/** The monthly points of the chart. Throws when a figure is missing, so nothing is drawn as zero. */
const toPoints = (json: ProjectionResponse): ProjectionDataPoint[] => {
  const points = (json.monthly_points ?? []).map((time, i) => ({
    time,
    ...Object.fromEntries(BANDS.map((band) => [band, json.confidence_bands?.[band]?.[i]])),
  })) as ProjectionDataPoint[];
  const complete = points.every((point) => BANDS.every((band) => Number.isFinite(point[band])));
  const figures = [json.probability_loss, json.probability_loss_20pct, json.parameters?.num_simulations];
  if (points.length < 2 || !complete || !figures.every(Number.isFinite)) {
    throw new Error("The projection is incomplete and is not shown.");
  }
  return points;
};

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
  const [result, setResult] = useState<ProjectionResponse | null>(null);

  // Shock scenario state
  const [shockScenarios, setShockScenarios] = useState<ShockScenario[]>([]);
  const [selectedShock, setSelectedShock] = useState<string>("none");
  const [shockError, setShockError] = useState(false);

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
      .then((res) => {
        if (!res.ok) throw new Error(res.statusText);
        return res.json();
      })
      .then((json) => setShockScenarios(json.scenarios))
      .catch(() => setShockError(true));
  }, []);

  // Fetch projection data
  useEffect(() => {
    const shock = selectedShock !== "none" ? selectedShock : null;
    const settings = {
      shockScenario: shock,
      shockLabel: shock ? shockScenarios.find((sc) => sc.id === shock)?.name ?? shock : null,
    };
    // The earlier projection no longer belongs to these settings, so the report must not use it
    onProjectionChange?.(null, settings);
    setData(null);
    setError(null);
    if (!canFetch) return;
    setLoading(true);
    let outdated = false;

    const requestBody: any = {
      weights,
      capital,
      accountType,
      taxYear,
      courtageClass,
      expectedReturn,
      risk,
      rebalancingFrequency,
    };

    if (shock) requestBody.shockScenario = shock;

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
        if (outdated) return;
        setData(toPoints(json));
        setResult(json);
        onProjectionChange?.(json as unknown as Record<string, unknown>, settings);
      })
      .catch((e) => {
        if (!outdated) setError(e.message || "The projection could not be calculated.");
      })
      .finally(() => {
        if (!outdated) setLoading(false);
      });
    return () => {
      outdated = true;
    };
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

  if (error || !data || !result) {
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

  // Growth is measured from the amount invested, so buying costs count as a loss
  const final = data[data.length - 1];
  const growthPercent = (value: number) => (value / capital - 1) * 100;
  const medianPerYear = (Math.pow(final.p50 / capital, 1 / 5) - 1) * 100;

  const pathCount = result.parameters.num_simulations.toLocaleString("en-US");

  // Get selected shock scenario details
  const activeShock = shockScenarios.find((s) => s.id === selectedShock);

  // Custom tooltip with detailed breakdown (compact)
  const CustomTooltip = ({ active, payload }: any) => {
    if (!active || !payload || payload.length === 0) return null;

    const point = payload[0]?.payload as ProjectionDataPoint;
    return (
      <div className="space-y-0.5" style={{ maxWidth: "160px" }}>
        <p className="font-semibold text-xs">Year {point.time.toFixed(1)}</p>
        <div className="space-y-0.5 text-[10px]">
          <div className="flex justify-between gap-2">
            <span style={{ color: optimisticColor }}>95th:</span>
            <span className="font-medium">{formatSEKAxis(point.p95)}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span style={{ color: medianColor }}>Median:</span>
            <span>{formatSEKAxis(point.p50)}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span style={{ color: pessimisticColor }}>5th:</span>
            <span className="font-medium">{formatSEKAxis(point.p5)}</span>
          </div>
        </div>
        <div className="border-t border-border pt-1 mt-1 text-[10px] text-muted-foreground">
          Growth:{" "}
          <span style={{ color: point.p50 >= capital ? optimisticColor : pessimisticColor }}>
            {growthPercent(point.p50).toFixed(1)}%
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
            <Badge variant="outline" className="text-[10px] ml-2">
              Monte Carlo
            </Badge>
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
                    Based on <strong>{pathCount} simulated paths</strong> using Geometric
                    Brownian Motion (GBM) with your portfolio's {`average yearly return of ${(expectedReturn * 100).toFixed(1)}%`} and
                    volatility of {(risk * 100).toFixed(1)}%.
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
            {`Simulated with your average yearly return of ${(expectedReturn * 100).toFixed(1)}%. Shaded bands show the range of outcomes.`}
          </p>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Shock Scenario Selector */}
          {shockError && (
            <p className="text-xs text-muted-foreground">
              The stress scenarios could not be loaded. The projection below has no stress added.
            </p>
          )}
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
                <br />
                This scenario is an assumption, not a measured event or a forecast.
              </AlertDescription>
            </Alert>
          )}

          {/* Summary Cards: neutral surfaces; only the change carries direction (sign + color) */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {[
              {
                label: "75th Percentile",
                icon: TrendingUp,
                value: final.p75,
                suffix: "over 5 years",
              },
              {
                label: "Median (50th)",
                icon: Minus,
                value: final.p50,
                suffix: `over 5 years (${medianPerYear < 0 ? "\u2212" : ""}${Math.abs(medianPerYear).toFixed(1)}%/yr)`,
                emphasis: true,
              },
              {
                label: "25th Percentile",
                icon: TrendingDown,
                value: final.p25,
                suffix: "over 5 years",
              },
            ].map(({ label, icon: Icon, value, suffix, emphasis }) => {
              const growth = growthPercent(value);
              return (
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
              );
            })}
          </div>

          {/* Probability metrics */}
          <div className="flex flex-wrap gap-4 text-sm">
            <div className="flex items-center gap-2">
              <span className="text-muted-foreground">Simulated outcomes below the amount invested:</span>
              <Badge variant={result.probability_loss > 30 ? "destructive" : "outline"}>
                {result.probability_loss.toFixed(1)}%
              </Badge>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-muted-foreground">More than 20% below:</span>
              <Badge variant={result.probability_loss_20pct > 10 ? "destructive" : "outline"}>
                {result.probability_loss_20pct.toFixed(1)}%
              </Badge>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-muted-foreground">1 in 20 outcomes ended below:</span>
              <span className="font-medium">{formatSEK(final.p5)}</span>
            </div>
          </div>

          {/* Chart */}
          <div className="h-80 w-full">
            <ResponsiveContainer width="100%" height="100%">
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
                    dataKey={(d: ProjectionDataPoint) => d.p95 - d.p5}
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
                    dataKey={(d: ProjectionDataPoint) => d.p90 - d.p10}
                    stackId="band80"
                    fill={medianColor}
                    fillOpacity={0.12}
                    stroke="none"
                    name="80% range"
                  />

                  {/* 50% confidence band (p25 to p75) - darkest */}
                  <Area
                    type="monotone"
                    dataKey="p25"
                    stackId="band50"
                    fill="transparent"
                    stroke="none"
                  />
                  <Area
                    type="monotone"
                    dataKey={(d: ProjectionDataPoint) => d.p75 - d.p25}
                    stackId="band50"
                    fill={medianColor}
                    fillOpacity={0.2}
                    stroke="none"
                    name="50% range"
                  />

                  {/* Median line */}
                  <Line
                    type="monotone"
                    dataKey="p50"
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
            </ResponsiveContainer>
          </div>

          {/* Explanatory text */}
          <div className="text-xs text-muted-foreground space-y-2 border-t pt-3">
            <p>
              This chart uses <strong>Monte Carlo simulation</strong> ({pathCount} paths) to
              show a range of possible portfolio values. The past says little about the
              future, so real results can fall outside every band.
            </p>
            <p>
              <strong>How to read:</strong> The solid line is the median: half of the simulated
              outcomes ended higher and half lower. 90% of them ended within the lightest band
              and 50% within the darkest.
            </p>
            <p>
              <strong>Two kinds of return:</strong> The simulation starts from the average yearly
              return and adds the ups and downs itself. The median therefore grows more slowly
              than the average, just as your compound yearly return is lower than your average one.
            </p>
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
            {result.tax_assumption && <p>{result.tax_assumption}</p>}
          </div>
          <DataSourceAttribution />
        </CardContent>
      </Card>
    </LandscapeHint>
  );
};
