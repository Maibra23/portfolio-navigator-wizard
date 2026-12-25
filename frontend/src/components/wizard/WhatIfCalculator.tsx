import React, { useState, useEffect } from "react";
import { formatPct, formatSEK } from "@/lib/format";
import { isFigure } from "@/lib/portfolioMetrics";
import { TAX_YEARS, fetchTaxComparison, ratesForYear, type TaxResult } from "@/lib/swedishTax";
import { FundTaxNote } from "./TaxSource";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Slider } from "@/components/ui/slider";
import { Calculator, Info, RefreshCw } from "lucide-react";
import { useDebounce } from "@/hooks/useDebounce";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";

interface WhatIfCalculatorProps {
  initialCapital: number;
  initialTaxYear: number;
  compoundReturn: number;
}

export const WhatIfCalculator: React.FC<WhatIfCalculatorProps> = ({
  initialCapital,
  initialTaxYear,
  compoundReturn,
}) => {
  const [simulatedCapital, setSimulatedCapital] = useState(initialCapital);
  const [simulatedTaxYear, setSimulatedTaxYear] = useState(initialTaxYear);
  const [taxResults, setTaxResults] = useState<TaxResult[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const debouncedCapital = useDebounce(simulatedCapital, 300);
  const debouncedTaxYear = useDebounce(simulatedTaxYear, 300);

  // Calculate taxes for all three account types (debounced to reduce API calls)
  useEffect(() => {
    setTaxResults([]);
    setError(null);
    if (debouncedCapital <= 0) return;
    let current = true;
    setLoading(true);
    fetchTaxComparison(debouncedCapital, debouncedTaxYear, compoundReturn)
      .then((results) => current && setTaxResults(results))
      .catch((e) => current && setError(e.message))
      .finally(() => current && setLoading(false));
    return () => {
      current = false;
    };
  }, [debouncedCapital, debouncedTaxYear, compoundReturn]);

  const handleReset = () => {
    setSimulatedCapital(initialCapital);
    setSimulatedTaxYear(initialTaxYear);
  };

  const lowestTax =
    taxResults.length > 0 ? Math.min(...taxResults.map((r) => r.annualTax)) : 0;
  const lowestTaxAccount = taxResults.find((r) => r.annualTax === lowestTax);

  return (
    <Card className="border border-border bg-muted/30">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm flex items-center gap-2">
          <Calculator className="h-4 w-4 text-primary" />
          Tax Impact Calculator
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="inline-flex cursor-help text-muted-foreground hover:text-foreground">
                <Info className="h-3.5 w-3.5" />
              </span>
            </TooltipTrigger>
            <TooltipContent side="top" className="max-w-sm">
              <p className="text-xs">
                Adjust capital and tax year to see how annual tax differs by
                account type (ISK, KF, AF).
              </p>
            </TooltipContent>
          </Tooltip>
          <Button
            variant="ghost"
            size="sm"
            onClick={handleReset}
            className="ml-auto h-6 px-2 text-xs"
          >
            <RefreshCw className="h-3 w-3 mr-1" />
            Reset
          </Button>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 pt-0">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium">Capital</label>
              <span className="text-xs font-semibold text-primary">
                {formatSEK(simulatedCapital)}
              </span>
            </div>
            <Slider
              value={[simulatedCapital]}
              onValueChange={([val]) => setSimulatedCapital(val)}
              min={50000}
              max={2000000}
              step={10000}
              className="w-full"
            />
            <div className="flex justify-between text-[10px] text-muted-foreground">
              <span>50,000</span>
              <span>2 000 000 SEK</span>
            </div>
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium">Tax Year</label>
            <div className="grid grid-cols-3 gap-1.5">
              {TAX_YEARS.map((year) => (
                <Button
                  key={year}
                  variant={simulatedTaxYear === year ? "default" : "outline"}
                  size="sm"
                  onClick={() => setSimulatedTaxYear(year)}
                  className="h-8 px-1 text-xs"
                >
                  {year} ({ratesForYear(year).tax_free_level / 1000}k free)
                </Button>
              ))}
            </div>
          </div>
        </div>

        {/* Real-time Results */}
        {loading ? (
          <div className="text-center py-4 text-sm text-muted-foreground">
            Calculating...
          </div>
        ) : error ? (
          <p className="text-sm text-destructive">{error}</p>
        ) : taxResults.length > 0 ? (
          <div className="space-y-3">
            <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide">
              Annual tax by account type
            </p>
            <div className="grid grid-cols-3 gap-2">
              {taxResults.map((result) => {
                const isLowest = result.annualTax === lowestTax;
                return (
                  <div
                    key={result.accountType}
                    className={`rounded-md border px-2 py-2 text-center ${
                      isLowest
                        ? "border-accent bg-accent/10"
                        : "border-border bg-card"
                    }`}
                  >
                    <p className="text-[10px] font-bold">
                      {result.accountType}
                    </p>
                    <p className="text-sm font-bold text-destructive">
                      {formatSEK(result.annualTax)}
                    </p>
                    <p className="text-[10px] text-muted-foreground">
                      {isFigure(result.effectiveTaxRate)
                        ? `${formatPct(result.effectiveTaxRate / 100, { decimals: 2 })} eff.`
                        : "\u2014"}
                    </p>
                  </div>
                );
              })}
            </div>
            {lowestTaxAccount && (
              <p className="text-[10px] text-muted-foreground">
                Lowest: <strong>{lowestTaxAccount.accountType}</strong> at{" "}
                <strong>
                  {formatSEK(lowestTaxAccount.annualTax)}/year
                </strong>
                {lowestTaxAccount.annualTax === 0 &&
                  (lowestTaxAccount.accountType === "AF"
                    ? " (a loss gives no tax)."
                    : " (below tax-free level).")}
              </p>
            )}
            <p className="text-[10px] text-muted-foreground">
              The AF example sells one year of return at{" "}
              {formatPct(compoundReturn)}. <FundTaxNote />
            </p>
            {(simulatedCapital !== initialCapital ||
              simulatedTaxYear !== initialTaxYear) && (
              <p className="text-[10px] text-muted-foreground">
                Simulated. Your settings:{" "}
                {formatSEK(initialCapital)}, {initialTaxYear}.
              </p>
            )}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
};
