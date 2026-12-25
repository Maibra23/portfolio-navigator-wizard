import { BarChart3, PieChart, Shield, TrendingUp } from "lucide-react";
import { ErrorWithRetry } from "@/components/app/ErrorWithRetry";
import { HistoryWarning } from "@/components/app/HistoryWarning";
import { StatCard } from "@/components/app/StatCard";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FinanceTooltip } from "@/components/ui/finance-tooltip";
import { formatPct } from "@/lib/format";
import { returnTone, type PortfolioMetrics } from "@/lib/portfolioMetrics";
import { MetricsSkeleton } from "./skeletons";

interface PortfolioPerformanceProps {
  metrics: PortfolioMetrics | null;
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
}

const withTooltip = (label: string, term: string) => (
  <span className="inline-flex items-center gap-1">
    {label}
    <FinanceTooltip term={term} />
  </span>
);

export function PortfolioPerformance({ metrics, isLoading, error, onRetry }: PortfolioPerformanceProps) {
  return (
    <Card className="bg-card border border-border" data-testid="portfolio-performance">
      <CardHeader className="pb-4">
        <CardTitle className="text-xl flex items-center gap-3 text-foreground">
          <BarChart3 className="h-6 w-6 text-info" />
          Your Portfolio Performance
        </CardTitle>
        <p className="text-muted-foreground">
          Calculated from monthly prices with your current weights. History says little about the future.
        </p>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <MetricsSkeleton />
        ) : error ? (
          <ErrorWithRetry message={error} onRetry={onRetry} />
        ) : metrics ? (
          <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <StatCard
              label={withTooltip("Yearly return (compound)", "compound_return")}
              icon={<TrendingUp aria-hidden="true" />}
              tone={returnTone(metrics.compoundReturn)}
              value={formatPct(metrics.compoundReturn)}
              caption={`Average yearly return ${formatPct(metrics.expectedReturn)}`}
            />
            <StatCard
              label={withTooltip("Risk (volatility)", "volatility")}
              icon={<Shield aria-hidden="true" />}
              value={formatPct(metrics.risk)}
              caption="How much the value swings in a year"
            />
            <StatCard
              label={withTooltip("Diversification", "diversification")}
              icon={<PieChart aria-hidden="true" />}
              value={`${metrics.diversificationScore.toFixed(0)}%`}
              caption="Portfolio balance"
            />
          </div>
          <HistoryWarning
            figures={[{
              expected_return: metrics.expectedReturn,
              compound_return: metrics.compoundReturn,
              sharpe_ratio: metrics.sharpeRatio,
            }]}
          />
          </div>
        ) : (
          <p className="py-4 text-center text-muted-foreground">No figures yet</p>
        )}
      </CardContent>
    </Card>
  );
}
