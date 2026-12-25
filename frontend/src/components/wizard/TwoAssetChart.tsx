import React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { toneText } from "@/components/app/tones";
import { formatPct } from "@/lib/format";
import { returnTone } from "@/lib/portfolioMetrics";

interface AssetStats {
  ticker: string;
  annualized_return: number;
  annualized_volatility: number;
  price_history: number[];
  last_price: number;
  start_date: string;
  end_date: string;
  data_source?: string;
}

interface TwoAssetPortfolio {
  weights: [number, number];
  return: number;
  risk: number;
}

interface TwoAssetAnalysis {
  ticker1: string;
  ticker2: string;
  asset1_stats: AssetStats;
  asset2_stats: AssetStats;
  correlation: number;
  portfolios: TwoAssetPortfolio[];
}

interface TwoAssetChartProps {
  analysis: TwoAssetAnalysis;
  customPortfolio: TwoAssetPortfolio;
  nvdaWeight: number;
}

export const TwoAssetChart: React.FC<TwoAssetChartProps> = ({
  analysis,
  customPortfolio,
  nvdaWeight,
}) => {
  // Create portfolio comparison data
  const portfolioData = [
    ...analysis.portfolios.map((portfolio, index) => ({
      name: String.fromCharCode(65 + index),
      weights: portfolio.weights.map((w) => Math.round(w * 100)),
      return: portfolio.return,
      risk: portfolio.risk,
      type: "static",
    })),
    {
      name: "Custom Portfolio",
      weights: [nvdaWeight, 100 - nvdaWeight],
      return: customPortfolio.return,
      risk: customPortfolio.risk,
      type: "custom",
    },
  ];

  const first = analysis.portfolios[0];
  const second = analysis.portfolios[analysis.portfolios.length - 1];
  const lowestSingle = Math.min(first.risk, second.risk);
  const lowestMix = Math.min(...analysis.portfolios.slice(1, -1).map((p) => p.risk));

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Portfolio Comparison</CardTitle>
        <p className="text-xs text-muted-foreground mt-1">
          Compare different portfolio allocations and their risk-return
          characteristics
        </p>
      </CardHeader>
      <CardContent className="pt-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Portfolio</TableHead>
              <TableHead>{analysis.ticker1} Weight</TableHead>
              <TableHead>{analysis.ticker2} Weight</TableHead>
              <TableHead>Average yearly return</TableHead>
              <TableHead>Risk (Volatility)</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {portfolioData.map((portfolio, index) => (
              <TableRow
                key={index}
                className={
                  portfolio.type === "custom"
                    ? "bg-primary/10 font-medium"
                    : ""
                }
              >
                <TableCell>
                  <div className="flex items-center gap-2">
                    <span>{portfolio.name}</span>
                    {portfolio.type === "custom" && (
                      <Badge variant="default" className="text-xs">
                        Current
                      </Badge>
                    )}
                  </div>
                </TableCell>
                <TableCell>{portfolio.weights[0]}%</TableCell>
                <TableCell>{portfolio.weights[1]}%</TableCell>
                <TableCell className={`font-medium ${toneText[returnTone(portfolio.return)]}`}>
                  {formatPct(portfolio.return)}
                </TableCell>
                <TableCell className="tabular text-foreground font-medium">
                  {(portfolio.risk * 100).toFixed(1)}%
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>

        <div className="mt-4 bg-muted/30 rounded-lg p-3 border border-border/50">
          <div className="text-xs text-muted-foreground space-y-2">
            <div>
              <strong className="text-foreground">
                Diversification Benefit:
              </strong>{" "}
              {lowestMix < lowestSingle
                ? `A mix of ${analysis.ticker1} and ${analysis.ticker2} has had lower risk (${formatPct(lowestMix)}) than either share alone (at least ${formatPct(lowestSingle)}).`
                : `No mix in the table has had lower risk than the calmer share alone (${formatPct(lowestSingle)}).`}
            </div>
            <div>
              <strong className="text-foreground">
                Risk-Return Trade-off:
              </strong>{" "}
              More {analysis.ticker1} instead of {analysis.ticker2} has meant{" "}
              {first.return >= second.return ? "a higher" : "a lower"} average
              return and {first.risk >= second.risk ? "higher" : "lower"} risk.
            </div>
            <div>
              <strong className="text-foreground">Correlation:</strong> The two
              shares have a correlation of {analysis.correlation.toFixed(2)}. At
              1 they move in step, at 0 they move independently.
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
};
