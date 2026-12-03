import React from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { TrendingUp, Shield, PieChart } from 'lucide-react';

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
  sharpe_ratio: number; // Keep for compatibility but will be set to 0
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
  nvdaWeight
}) => {
  // Create portfolio comparison data
  const portfolioData = [
    {
      name: 'A',
      weights: [100, 0],
      return: analysis.portfolios[0]?.return || 0,
      risk: analysis.portfolios[0]?.risk || 0,
      type: 'static'
    },
    {
      name: 'B',
      weights: [75, 25],
      return: analysis.portfolios[1]?.return || 0,
      risk: analysis.portfolios[1]?.risk || 0,
      type: 'static'
    },
    {
      name: 'C',
      weights: [50, 50],
      return: analysis.portfolios[2]?.return || 0,
      risk: analysis.portfolios[2]?.risk || 0,
      type: 'static'
    },
    {
      name: 'D',
      weights: [25, 75],
      return: analysis.portfolios[3]?.return || 0,
      risk: analysis.portfolios[3]?.risk || 0,
      type: 'static'
    },
    {
      name: 'E',
      weights: [0, 100],
      return: analysis.portfolios[4]?.return || 0,
      risk: analysis.portfolios[4]?.risk || 0,
      type: 'static'
    },
    {
      name: 'Custom Portfolio',
      weights: [nvdaWeight, 100 - nvdaWeight],
      return: customPortfolio.return,
      risk: customPortfolio.risk,
      type: 'custom'
    }
  ];

  return (
    <Card className="shadow-card">
      <CardHeader className="pb-3">
        <CardTitle className="text-[15px] font-semibold">Portfolio Comparison</CardTitle>
        <p className="text-[13px] text-muted-foreground mt-1">
          Compare different portfolio allocations and their risk-return characteristics
        </p>
      </CardHeader>
      <CardContent className="pt-0">
        <div className="overflow-x-auto rounded-md border">
        <Table className="min-w-[480px] text-[13px]">
          <TableHeader>
            <TableRow>
              <TableHead>Portfolio</TableHead>
              <TableHead className="text-right">{analysis.ticker1} Weight</TableHead>
              <TableHead className="text-right">{analysis.ticker2} Weight</TableHead>
              <TableHead className="text-right">Expected Return</TableHead>
              <TableHead className="text-right">Risk (Volatility)</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {portfolioData.map((portfolio, index) => (
              <TableRow 
                key={index}
                className={portfolio.type === 'custom' ? 'bg-primary/5 font-medium' : ''}
              >
                <TableCell>
                  <div className="flex items-center gap-2">
                    <span>{portfolio.name}</span>
                    {portfolio.type === 'custom' && (
                      <Badge variant="default" className="text-xs">
                        Current
                      </Badge>
                    )}
                      </div>
                </TableCell>
                <TableCell className="tabular text-right">{portfolio.weights[0]}%</TableCell>
                <TableCell className="tabular text-right">{portfolio.weights[1]}%</TableCell>
                <TableCell className={`tabular text-right font-medium ${portfolio.return < 0 ? 'text-loss' : 'text-gain'}`}>
                  {(portfolio.return * 100).toFixed(1)}%
                </TableCell>
                <TableCell className="tabular text-right font-medium text-foreground">
                  {(portfolio.risk * 100).toFixed(1)}%
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        </div>
        
        <div className="mt-4 rounded-lg border bg-muted/30 p-3">
          <div className="text-[13px] text-muted-foreground space-y-2">
            <div>
              <strong className="text-foreground">Diversification Benefit:</strong> Combining {analysis.ticker1} and {analysis.ticker2} reduces overall portfolio risk.
            </div>
            <div>
              <strong className="text-foreground">Risk-Return Trade-off:</strong> Higher {analysis.ticker1} allocation increases both potential return and risk.
            </div>
            <div>
              <strong className="text-foreground">Correlation:</strong> These stocks have a correlation of {(analysis.correlation * 100).toFixed(0)}%, providing diversification benefits.
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}; 