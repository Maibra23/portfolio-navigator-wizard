 
import React from "react";
import { AlertTriangle } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { formatPct, formatRatio } from "@/lib/format";
import { isFigure, type PortfolioFigures } from "@/lib/portfolioMetrics";
import { useTheme } from "@/hooks/useTheme";
import { getChartTheme } from "@/utils/chartThemes";
import { HistoryWarning } from "@/components/app/HistoryWarning";
import { DataTable } from "@/components/app/DataTable";
import { SeriesMarker } from "@/components/app/SeriesMarker";
import { portfolio as portfolioIdentity } from "@/lib/seriesColors";

interface ComparedPortfolio {
  tickers: string[];
  weights: Record<string, number>;
  metrics: PortfolioFigures;
}

interface TripleOptimizationResults {
  current_portfolio: ComparedPortfolio;
  weights_optimized_portfolio: { optimized_portfolio: ComparedPortfolio };
  market_optimized_portfolio?: { optimized_portfolio: ComparedPortfolio } | null;
  optimization_metadata?: {
    recommendation?: "current" | "weights" | "market";
  };
}

const METRIC_ROWS: {
  key: keyof PortfolioFigures;
  label: string;
  format: (value: number) => string;
  /** Colour of the difference. Risk has none, because more or less is a choice. */
  coloured: boolean;
}[] = [
  { key: "compound_return", label: "Yearly return (compound)", format: formatPct, coloured: true },
  { key: "expected_return", label: "Average yearly return", format: formatPct, coloured: true },
  { key: "risk", label: "Risk (volatility)", format: formatPct, coloured: false },
  { key: "sharpe_ratio", label: "Sharpe ratio", format: formatRatio, coloured: true },
];

interface PortfolioComparisonTableProps {
  tripleOptimizationResults: TripleOptimizationResults;
  selectedPortfolio?: "current" | "weights" | "market";
  onPortfolioSelect?: (portfolio: "current" | "weights" | "market") => void;
  showSelectionButtons?: boolean;
  className?: string;
}

export const PortfolioComparisonTable: React.FC<
  PortfolioComparisonTableProps
> = ({
  tripleOptimizationResults,
  selectedPortfolio = "current",
  onPortfolioSelect,
  showSelectionButtons = true,
  className = "",
}) => {
  // Get current theme for dynamic colors
  const { theme } = useTheme();
  const chartTheme = getChartTheme(theme);

  const hasMarketOptimized =
    !!tripleOptimizationResults.market_optimized_portfolio;
  const recommendation =
    tripleOptimizationResults.optimization_metadata?.recommendation;

  const current = tripleOptimizationResults.current_portfolio.metrics;
  const weights =
    tripleOptimizationResults.weights_optimized_portfolio.optimized_portfolio
      .metrics;
  const market =
    tripleOptimizationResults.market_optimized_portfolio?.optimized_portfolio
      .metrics;

  /** The difference from the current portfolio, or null when a figure is missing */
  const difference = (metrics: PortfolioFigures | undefined, key: keyof PortfolioFigures) =>
    isFigure(metrics?.[key]) && isFigure(current[key])
      ? (metrics[key] as number) - (current[key] as number)
      : null;

  const figure = (
    metrics: PortfolioFigures,
    { key, format, coloured }: (typeof METRIC_ROWS)[number],
  ) => {
    const diff = metrics === current ? null : difference(metrics, key);
    const tone = !coloured || !diff ? "text-muted-foreground" : diff > 0 ? "text-gain" : "text-loss";
    return (
      <>
        <span className="font-semibold text-foreground">
          {format(metrics[key] as number)}
        </span>
        {diff !== null && (
          <span className={`ml-1 text-xs tabular ${tone}`}>
            ({diff > 0 ? "+" : ""}
            {format(diff)})
          </span>
        )}
      </>
    );
  };

  const bestSharpe = (metrics: PortfolioFigures | undefined) =>
    isFigure(metrics?.sharpe_ratio) &&
    [current, weights, market].every(
      (m) => !isFigure(m?.sharpe_ratio) || m.sharpe_ratio <= (metrics.sharpe_ratio as number),
    );

  const periods = [current, weights, market].map((m) => m?.data_points).filter(isFigure);
  const differentPeriods = new Set(periods).size > 1;
  const years = (metrics: PortfolioFigures | undefined) =>
    isFigure(metrics?.data_points) ? `${(metrics.data_points / 12).toFixed(1)} years` : "missing";

  return (
    <div
      className={`mt-6 pt-6 ${className}`}
      style={{ borderTop: `1px solid ${chartTheme.border}` }}
    >
      <h5
        className="font-semibold text-center mb-4"
        style={{ color: chartTheme.text.primary }}
      >
        Portfolio Comparison
      </h5>
      <HistoryWarning figures={[current, weights, market]} />
      {differentPeriods && (
        <Alert className="mb-4 border-warning/40">
          <AlertTriangle className="h-4 w-4 text-warning" />
          <AlertDescription>
            These portfolios are measured over different periods, because some shares have a shorter history. A short
            period can leave out a whole crisis, so do not read the differences as a real improvement.
          </AlertDescription>
        </Alert>
      )}

      <DataTable
        caption="Portfolio comparison: Current, Weights-Optimized and Market-Optimized"
        minWidth={hasMarketOptimized ? 640 : 480}
        columns={[
          { key: "metric", header: "Metric" },
          { key: "current", align: "center", highlight: recommendation === "current", header: (
          <span className="flex flex-col items-center gap-1">
            <SeriesMarker shape={portfolioIdentity.current.shape} color={portfolioIdentity.current.color} />
            <span className="font-medium text-foreground">Current</span>
            {recommendation === "current" && (
              <span className="text-xs font-medium text-primary">Recommended</span>
            )}
          </span>
        ) },
          { key: "weights", align: "center", highlight: recommendation === "weights", header: (
          <span className="flex flex-col items-center gap-1">
            <SeriesMarker shape={portfolioIdentity.weights.shape} color={portfolioIdentity.weights.color} />
            <span className="font-medium text-foreground">Weights-Opt</span>
            {recommendation === "weights" && (
              <span className="text-xs font-medium text-primary">Recommended</span>
            )}
          </span>
        ) },
          ...(hasMarketOptimized
            ? [{ key: "market", align: "center" as const, highlight: recommendation === "market", header: (
          <span className="flex flex-col items-center gap-1">
            <SeriesMarker shape={portfolioIdentity.market.shape} color={portfolioIdentity.market.color} />
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="font-medium text-foreground cursor-help">Market-Opt</span>
                </TooltipTrigger>
                <TooltipContent className="max-w-xs">
                  <p>Explores the entire market to find the best stocks and allocations, potentially replacing some of your current holdings for better risk-adjusted returns.</p>
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
            {recommendation === "market" && (
              <span className="text-xs font-medium text-primary">Recommended</span>
            )}
          </span>
        ) }]
            : []),
        ]}
        rows={[
          ...METRIC_ROWS.map((row) => ({
            key: row.key,
            cells: {
              metric: row.label,
              current: figure(current, row),
              weights: figure(weights, row),
              market: market ? figure(market, row) : null,
            },
          })),
          {
            key: "period",
            cells: {
              metric: "Measured over",
              current: years(current),
              weights: years(weights),
              market: market ? years(market) : null,
            },
          },
          {
            key: "tickers",
            cells: {
              metric: (
                <>
                  Tickers

                </>
              ),
              current: (
                <>
                  <span
                    className="text-xs"
                    style={{ color: chartTheme.text.secondary }}
                  >
                    {tripleOptimizationResults.current_portfolio.tickers.join(
                      ", ",
                    ) || "N/A"}
                  </span>

                </>
              ),
              weights: (
                <>
                  <span
                    className="text-xs"
                    style={{ color: chartTheme.text.secondary }}
                  >
                    {tripleOptimizationResults.weights_optimized_portfolio.optimized_portfolio.tickers.join(
                      ", ",
                    ) || "N/A"}
                  </span>

                </>
              ),
              market: hasMarketOptimized ? (
                <>
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span
                          className="text-xs cursor-help underline decoration-dotted"
                          style={{ color: chartTheme.text.secondary }}
                        >
                          {tripleOptimizationResults.market_optimized_portfolio.optimized_portfolio.tickers
                            .slice(0, 5)
                            .join(", ")}
                          {tripleOptimizationResults
                            .market_optimized_portfolio.optimized_portfolio
                            .tickers.length > 5 && "..."}
                        </span>
                      </TooltipTrigger>
                      <TooltipContent side="top" className="max-w-sm">
                        <p className="font-semibold text-xs mb-1">
                          Market-Opt tickers
                        </p>
                        <p className="text-xs whitespace-normal">
                          {tripleOptimizationResults.market_optimized_portfolio.optimized_portfolio.tickers.join(
                            ", ",
                          )}
                        </p>
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>

                </>
              ) : null,
            },
          },
          {
            key: "topWeights",
            cells: {
              metric: (
                <>
                  Top 3 Weights

                </>
              ),
              current: (
                <>
                  <span
                    className="text-xs"
                    style={{ color: chartTheme.text.secondary }}
                  >
                    {Object.entries(
                      tripleOptimizationResults.current_portfolio.weights || {},
                    )
                      .sort(([, a], [, b]) => (b as number) - (a as number))
                      .slice(0, 3)
                      .map(
                        ([ticker, weight]) =>
                          `${ticker}: ${formatPct(weight as number)}`,
                      )
                      .join(", ") || "N/A"}
                  </span>

                </>
              ),
              weights: (
                <>
                  <span
                    className="text-xs"
                    style={{ color: chartTheme.text.secondary }}
                  >
                    {Object.entries(
                      tripleOptimizationResults.weights_optimized_portfolio
                        .optimized_portfolio.weights || {},
                    )
                      .sort(([, a], [, b]) => (b as number) - (a as number))
                      .slice(0, 3)
                      .map(
                        ([ticker, weight]) =>
                          `${ticker}: ${formatPct(weight as number)}`,
                      )
                      .join(", ") || "N/A"}
                  </span>

                </>
              ),
              market: hasMarketOptimized ? (
                <>
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span
                          className="text-xs cursor-help underline decoration-dotted"
                          style={{ color: chartTheme.text.secondary }}
                        >
                          {Object.entries(
                            tripleOptimizationResults
                              .market_optimized_portfolio.optimized_portfolio
                              .weights || {},
                          )
                            .sort(
                              ([, a], [, b]) => (b as number) - (a as number),
                            )
                            .slice(0, 3)
                            .map(
                              ([ticker, weight]) =>
                                `${ticker}: ${formatPct(weight as number)}`,
                            )
                            .join(", ") || "N/A"}
                        </span>
                      </TooltipTrigger>
                      <TooltipContent side="top" className="max-w-sm">
                        <p className="font-semibold text-xs mb-1">
                          Market-Opt weight allocations
                        </p>
                        <ul className="text-xs list-none space-y-0.5">
                          {Object.entries(
                            tripleOptimizationResults
                              .market_optimized_portfolio.optimized_portfolio
                              .weights || {},
                          )
                            .sort(
                              ([, a], [, b]) => (b as number) - (a as number),
                            )
                            .map(([ticker, weight]) => (
                              <li key={ticker}>
                                {ticker}: {formatPct(weight as number)}
                              </li>
                            ))}
                        </ul>
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>

                </>
              ) : null,
            },
          },
          {
            key: "strengths",
            cells: {
              metric: (
                <>
                  Key Strengths

                </>
              ),
              current: (
                <>
                  <div
                    className="text-xs space-y-1"
                    style={{ color: chartTheme.text.secondary }}
                  >
                    <div>• Your actual holdings</div>
                    <div>• Familiar stocks</div>
                  </div>

                </>
              ),
              weights: (
                <>
                  <div
                    className="text-xs space-y-1"
                    style={{ color: chartTheme.text.secondary }}
                  >
                    {difference(weights, "risk") < 0 && <div>• Lower risk</div>}
                    {difference(weights, "sharpe_ratio") > 0 && (
                      <div>• Better Sharpe</div>
                    )}
                    <div>• Same tickers</div>
                    <div>• Easy transition</div>
                  </div>

                </>
              ),
              market: hasMarketOptimized ? (
                <>
                  <div
                    className="text-xs space-y-1"
                    style={{ color: chartTheme.text.secondary }}
                  >
                    {difference(market, "compound_return") > 0 && (
                      <div>• Higher return</div>
                    )}
                    {bestSharpe(market) && <div>• Best Sharpe</div>}
                    <div>• Market diversity</div>
                    <div>• New opportunities</div>
                  </div>

                </>
              ) : null,
            },
          },
        ]}
      />
      {showSelectionButtons && onPortfolioSelect && (
        <div className="mt-4">
        <div
          className={`grid gap-3 ${hasMarketOptimized ? "grid-cols-3" : "grid-cols-2"}`}
        >
          <Button
            variant={
              selectedPortfolio === "current" ? "default" : "outline"
            }
            onClick={() => onPortfolioSelect("current")}
            className={`w-full text-sm ${selectedPortfolio === "current" ? "bg-series-current hover:bg-series-current/90 text-background border-series-current" : "border-border bg-card"}`}
          >
            {selectedPortfolio === "current"
              ? "Selected"
              : "Select Current"}
          </Button>
          <Button
            variant={
              selectedPortfolio === "weights" ? "default" : "outline"
            }
            onClick={() => onPortfolioSelect("weights")}
            className={`w-full text-sm ${selectedPortfolio === "weights" ? "bg-series-weights hover:bg-series-weights/90 text-background border-series-weights" : "border-border bg-card"}`}
          >
            {selectedPortfolio === "weights"
              ? "Selected"
              : "Select Weights-Opt"}
          </Button>
          {/* Market-Opt button - only show if market_optimized_portfolio exists */}
          {hasMarketOptimized && (
            <Button
              variant={
                selectedPortfolio === "market" ? "default" : "outline"
              }
              onClick={() => onPortfolioSelect("market")}
              className={`w-full text-sm ${selectedPortfolio === "market" ? "bg-series-market hover:bg-series-market/90 text-background border-series-market" : "border-border bg-card"}`}
            >
              {selectedPortfolio === "market"
                ? "Selected"
                : "Select Market-Opt"}
            </Button>
          )}
        </div>

        </div>
      )}
    </div>
  );
};
