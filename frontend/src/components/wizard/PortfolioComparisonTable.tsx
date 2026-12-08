 
import React from "react";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { formatPercent, formatNumber } from "@/utils/numberFormat";
import { useTheme } from "@/hooks/useTheme";
import { getChartTheme } from "@/utils/chartThemes";
import { DataTable } from "@/components/app/DataTable";
import { SeriesMarker } from "@/components/app/SeriesMarker";
import { portfolio as portfolioIdentity } from "@/lib/seriesColors";

interface TripleOptimizationResults {
  current_portfolio: {
    tickers: string[];
    weights: Record<string, number>;
    metrics: {
      expected_return: number;
      risk: number;
      sharpe_ratio: number;
    };
  };
  weights_optimized_portfolio: {
    optimized_portfolio: {
      tickers: string[];
      weights: Record<string, number>;
      metrics: {
        expected_return: number;
        risk: number;
        sharpe_ratio: number;
      };
    };
  };
  market_optimized_portfolio?: {
    optimized_portfolio: {
      tickers: string[];
      weights: Record<string, number>;
      metrics: {
        expected_return: number;
        risk: number;
        sharpe_ratio: number;
      };
    };
  } | null;
  comparison: {
    weights_vs_current: {
      return_difference: number;
      risk_difference: number;
      sharpe_difference: number;
    };
    market_vs_current?: {
      return_difference: number;
      risk_difference: number;
      sharpe_difference: number;
    } | null;
    best_sharpe?: "current" | "weights" | "market";
  };
  optimization_metadata?: {
    recommendation?: "current" | "weights" | "market";
  };
}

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
          {
            key: "expectedReturn",
            cells: {
              metric: (
                <>
                  Expected Return

                </>
              ),
              current: (
                <>
                  <span
                    className="font-semibold"
                    style={{ color: chartTheme.text.primary }}
                  >
                    {formatPercent(
                      tripleOptimizationResults.current_portfolio.metrics
                        .expected_return,
                    )}
                  </span>

                </>
              ),
              weights: (
                <>
                  <div>
                    <span
                      className="font-semibold"
                      style={{ color: chartTheme.text.primary }}
                    >
                      {formatPercent(
                        tripleOptimizationResults.weights_optimized_portfolio
                          .optimized_portfolio.metrics.expected_return,
                      )}
                    </span>
                    {tripleOptimizationResults.comparison?.weights_vs_current && (
                      <span
                        className={`ml-1 text-xs ${tripleOptimizationResults.comparison.weights_vs_current.return_difference >= 0 ? "text-gain" : "text-loss"}`}
                      >
                        (
                        {tripleOptimizationResults.comparison.weights_vs_current
                          .return_difference >= 0
                          ? "+"
                          : ""}
                        {formatPercent(
                          tripleOptimizationResults.comparison.weights_vs_current
                            .return_difference,
                        )}
                        )
                      </span>
                    )}
                  </div>

                </>
              ),
              market: hasMarketOptimized ? (
                <>
                  <div>
                    <span
                      className="font-semibold"
                      style={{ color: chartTheme.text.primary }}
                    >
                      {formatPercent(
                        tripleOptimizationResults.market_optimized_portfolio
                          .optimized_portfolio.metrics.expected_return,
                      )}
                    </span>
                    {tripleOptimizationResults.comparison
                      ?.market_vs_current && (
                      <span
                        className={`ml-1 text-xs ${tripleOptimizationResults.comparison.market_vs_current.return_difference >= 0 ? "text-gain" : "text-loss"}`}
                      >
                        (
                        {tripleOptimizationResults.comparison
                          .market_vs_current.return_difference >= 0
                          ? "+"
                          : ""}
                        {formatPercent(
                          tripleOptimizationResults.comparison
                            .market_vs_current.return_difference,
                        )}
                        )
                      </span>
                    )}
                  </div>

                </>
              ) : null,
            },
          },
          {
            key: "risk",
            cells: {
              metric: (
                <>
                  Risk (Volatility)

                </>
              ),
              current: (
                <>
                  <span
                    className="font-semibold"
                    style={{ color: chartTheme.text.primary }}
                  >
                    {formatPercent(
                      tripleOptimizationResults.current_portfolio.metrics.risk,
                    )}
                  </span>

                </>
              ),
              weights: (
                <>
                  <div>
                    <span
                      className="font-semibold"
                      style={{ color: chartTheme.text.primary }}
                    >
                      {formatPercent(
                        tripleOptimizationResults.weights_optimized_portfolio
                          .optimized_portfolio.metrics.risk,
                      )}
                    </span>
                    {tripleOptimizationResults.comparison?.weights_vs_current && (
                      <span
                        className={`ml-1 text-xs ${tripleOptimizationResults.comparison.weights_vs_current.risk_difference <= 0 ? "text-gain" : "text-loss"}`}
                      >
                        (
                        {tripleOptimizationResults.comparison.weights_vs_current
                          .risk_difference <= 0
                          ? ""
                          : "+"}
                        {formatPercent(
                          tripleOptimizationResults.comparison.weights_vs_current
                            .risk_difference,
                        )}
                        )
                      </span>
                    )}
                  </div>

                </>
              ),
              market: hasMarketOptimized ? (
                <>
                  <div>
                    <span
                      className="font-semibold"
                      style={{ color: chartTheme.text.primary }}
                    >
                      {formatPercent(
                        tripleOptimizationResults.market_optimized_portfolio
                          .optimized_portfolio.metrics.risk,
                      )}
                    </span>
                    {tripleOptimizationResults.comparison
                      ?.market_vs_current && (
                      <span
                        className={`ml-1 text-xs ${tripleOptimizationResults.comparison.market_vs_current.risk_difference <= 0 ? "text-gain" : "text-loss"}`}
                      >
                        (
                        {tripleOptimizationResults.comparison
                          .market_vs_current.risk_difference <= 0
                          ? ""
                          : "+"}
                        {formatPercent(
                          tripleOptimizationResults.comparison
                            .market_vs_current.risk_difference,
                        )}
                        )
                      </span>
                    )}
                  </div>

                </>
              ) : null,
            },
          },
          {
            key: "sharpe",
            cells: {
              metric: (
                <>
                  Sharpe Ratio

                </>
              ),
              current: (
                <>
                  <span
                    className="font-semibold"
                    style={{ color: chartTheme.text.primary }}
                  >
                    {formatNumber(
                      tripleOptimizationResults.current_portfolio.metrics
                        .sharpe_ratio,
                      { maxDecimals: 2 },
                    )}
                  </span>

                </>
              ),
              weights: (
                <>
                  <div>
                    <span
                      className="font-semibold"
                      style={{ color: chartTheme.text.primary }}
                    >
                      {formatNumber(
                        tripleOptimizationResults.weights_optimized_portfolio
                          .optimized_portfolio.metrics.sharpe_ratio,
                        { maxDecimals: 2 },
                      )}
                    </span>
                    {tripleOptimizationResults.comparison?.weights_vs_current && (
                      <span
                        className={`ml-1 text-xs ${tripleOptimizationResults.comparison.weights_vs_current.sharpe_difference >= 0 ? "text-gain" : "text-loss"}`}
                      >
                        (
                        {tripleOptimizationResults.comparison.weights_vs_current
                          .sharpe_difference >= 0
                          ? "+"
                          : ""}
                        {formatNumber(
                          tripleOptimizationResults.comparison.weights_vs_current
                            .sharpe_difference,
                          { maxDecimals: 2 },
                        )}
                        )
                      </span>
                    )}
                  </div>

                </>
              ),
              market: hasMarketOptimized ? (
                <>
                  <div>
                    <span
                      className="font-semibold"
                      style={{ color: chartTheme.text.primary }}
                    >
                      {formatNumber(
                        tripleOptimizationResults.market_optimized_portfolio
                          .optimized_portfolio.metrics.sharpe_ratio,
                        { maxDecimals: 2 },
                      )}
                    </span>
                    {tripleOptimizationResults.comparison
                      ?.market_vs_current && (
                      <span
                        className={`ml-1 text-xs ${tripleOptimizationResults.comparison.market_vs_current.sharpe_difference >= 0 ? "text-gain" : "text-loss"}`}
                      >
                        (
                        {tripleOptimizationResults.comparison
                          .market_vs_current.sharpe_difference >= 0
                          ? "+"
                          : ""}
                        {formatNumber(
                          tripleOptimizationResults.comparison
                            .market_vs_current.sharpe_difference,
                          { maxDecimals: 2 },
                        )}
                        )
                      </span>
                    )}
                  </div>

                </>
              ) : null,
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
                          `${ticker}: ${formatPercent(weight as number)}`,
                      )
                      .join(", ") || "Equal"}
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
                          `${ticker}: ${formatPercent(weight as number)}`,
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
                                `${ticker}: ${formatPercent(weight as number)}`,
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
                                {ticker}: {formatPercent(weight as number)}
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
                    {tripleOptimizationResults.comparison.weights_vs_current
                      .risk_difference < 0 && <div>• Lower risk</div>}
                    {tripleOptimizationResults.comparison.weights_vs_current
                      .sharpe_difference > 0 && <div>• Better Sharpe</div>}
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
                    {tripleOptimizationResults.comparison.market_vs_current &&
                      tripleOptimizationResults.comparison.market_vs_current
                        .return_difference > 0 && <div>• Higher return</div>}
                    {tripleOptimizationResults.comparison.best_sharpe ===
                      "market" && <div>• Best Sharpe</div>}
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
            className={`w-full text-sm ${selectedPortfolio === "current" ? "bg-loss hover:bg-loss text-loss-foreground border-loss" : "border-border bg-card"}`}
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
            className={`w-full text-sm ${selectedPortfolio === "weights" ? "bg-primary hover:bg-primary text-primary-foreground border-primary" : "border-border bg-card"}`}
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
              className={`w-full text-sm ${selectedPortfolio === "market" ? "bg-gain hover:bg-gain text-gain-foreground border-gain" : "border-border bg-card"}`}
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
