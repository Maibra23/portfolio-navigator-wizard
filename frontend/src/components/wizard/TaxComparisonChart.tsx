import React from "react";
import { formatPct, formatSEK } from "@/lib/format";
import { isFigure } from "@/lib/portfolioMetrics";
import type { TaxResult } from "@/lib/swedishTax";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  Cell,
  LabelList,
} from "recharts";
import { useTheme } from "@/hooks/useTheme";
import { getChartTheme } from "@/utils/chartThemes";
import { getRechartsTooltipProps } from "@/utils/rechartsTooltipConfig";
import { FundTaxNote } from "./TaxSource";

interface TaxComparisonChartProps {
  capital: number;
  taxYear: number;
  /** Compound yearly return. The AF example sells one year of it. */
  compoundReturn: number;
  selectedAccountType?: string;
  data: TaxResult[];
}

const effectiveRate = (item: TaxResult) =>
  `${isFigure(item.effectiveTaxRate) ? formatPct(item.effectiveTaxRate / 100, { decimals: 2 }) : "\u2014"} eff.`;

export const TaxComparisonChart: React.FC<TaxComparisonChartProps> = ({
  capital,
  taxYear,
  compoundReturn,
  selectedAccountType,
  data,
}) => {
  const { theme } = useTheme();
  const chartTheme = getChartTheme(theme);

  // Find the lowest tax option
  const lowestTax = Math.min(...data.map((d) => d.annualTax));
  const potentialSavings = data.find(
    (d) => d.accountType === selectedAccountType,
  )?.annualTax;
  const savingsAmount =
    potentialSavings && potentialSavings > lowestTax
      ? potentialSavings - lowestTax
      : 0;

  // Custom tooltip (compact)
  const CustomTooltip = ({ active, payload }: any) => {
    if (!active || !payload || payload.length === 0) return null;

    const data = payload[0].payload;
    return (
      <div className="space-y-0.5">
        <p className="font-semibold text-xs">{data.accountType}</p>
        <p className="text-[10px] text-muted-foreground">
          {formatSEK(data.annualTax)} · {effectiveRate(data)}
        </p>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Summary row — compact */}
      <div className="grid grid-cols-3 gap-2">
        {data.map((item) => {
          const isSelected = item.accountType === selectedAccountType;
          const isLowest = item.annualTax === lowestTax;
          return (
            <div
              key={item.accountType}
              className={`rounded-md border px-2 py-2 text-center ${
                isSelected
                  ? "border-primary bg-primary/10"
                  : isLowest
                    ? "border-accent bg-accent/10"
                    : "border-border bg-muted/30"
              }`}
            >
              <p className="text-[10px] font-bold">{item.accountType}</p>
              <p className={`tabular text-sm font-bold ${item.annualTax > 0 ? "text-warning" : "text-foreground"}`}>
                {formatSEK(item.annualTax)}
              </p>
              {item.annualTax === 0 && (
                <p className="text-caption font-medium text-gain">No tax</p>
              )}
              <p className="text-[10px] text-muted-foreground">
                {effectiveRate(item)}
              </p>
            </div>
          );
        })}
      </div>

      {/* Chart */}
      <div className="h-56 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={data}
            margin={{ top: 20, right: 30, left: 20, bottom: 20 }}
          >
            <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.grid} />
            <XAxis
              dataKey="accountType"
              tick={{ fontSize: 12 }}
              label={{
                value: "Account Type",
                position: "insideBottom",
                offset: -10,
                style: { fontSize: 12 },
              }}
            />
            <YAxis
              tick={{ fontSize: 11 }}
              label={{
                value: "Annual Tax (SEK)",
                angle: -90,
                position: "insideLeft",
                style: { fontSize: 11 },
              }}
            />
            <Tooltip content={<CustomTooltip />} {...getRechartsTooltipProps(theme)} />
            <Legend wrapperStyle={{ fontSize: "11px", paddingTop: "10px" }} />
            <Bar
              dataKey="annualTax"
              name="Annual Tax (SEK)"
              radius={[8, 8, 0, 0]}
              minPointSize={2}
            >
              <LabelList
                dataKey="annualTax"
                position="top"
                className="fill-muted-foreground text-caption"
                formatter={(v: number) => (v === 0 ? "No tax" : formatSEK(v))}
              />
              {data.map((entry, index) => {
                const isSelected = entry.accountType === selectedAccountType;
                const isLowest = entry.annualTax === lowestTax;
                return (
                  <Cell
                    key={`cell-${index}`}
                    fill={entry.annualTax > 0 ? "hsl(var(--warning))" : "hsl(var(--gain))"}
                    fillOpacity={isSelected || isLowest ? 1 : 0.7}
                  />
                );
              })}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>

      {/* Insights */}
      {savingsAmount > 0 && (
        <div className="bg-info/10 border border-info/30 rounded-lg p-3">
          <p className="text-xs font-semibold text-foreground mb-1">
            Potential Tax Savings
          </p>
          <p className="text-xs text-muted-foreground">
            In this example the lowest tax is{" "}
            <strong>{formatSEK(savingsAmount)}</strong> lower than in{" "}
            <strong>{selectedAccountType}</strong> for {taxYear}. The difference
            changes with your return, your capital and the tax rates of each year.
          </p>
        </div>
      )}

      {data.some((d) => d.accountType === "ISK" && d.annualTax === 0) && (
        <div className="bg-accent/10 border border-accent/30 rounded-lg p-3">
          <p className="text-xs font-semibold text-foreground mb-1">
            Below the Tax-Free Level
          </p>
          <p className="text-xs text-muted-foreground">
            With your capital of {formatSEK(capital)} and tax
            year {taxYear}, you're below the tax-free level for ISK/KF accounts.
            The level is shared by all your ISK and KF accounts, so other
            savings there count too.
          </p>
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        <strong>Note:</strong> The AF example sells shares with one year of
        return at your compound yearly return (
        {formatPct(compoundReturn)}). A loss gives no tax. Actual AF tax depends
        on when and what you sell. <FundTaxNote />
      </p>
    </div>
  );
};
