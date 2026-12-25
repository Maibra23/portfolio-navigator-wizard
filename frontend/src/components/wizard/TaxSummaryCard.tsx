import React from "react";
import { formatPct, formatSEK } from "@/lib/format";
import { isFigure } from "@/lib/portfolioMetrics";
import type { TaxResult } from "@/lib/swedishTax";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Loader2 } from "lucide-react";

interface TaxSummaryCardProps {
  taxCalculation: TaxResult | null;
  isLoading: boolean;
}

/** The yearly tax of the chosen account type in one line. */
export const TaxSummaryCard: React.FC<TaxSummaryCardProps> = ({
  taxCalculation,
  isLoading,
}) => {
  if (isLoading) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        Calculating tax...
      </div>
    );
  }
  if (!taxCalculation) {
    return (
      <div className="text-sm text-muted-foreground">
        No tax calculation available
      </div>
    );
  }
  return (
    <div className="flex items-baseline gap-2 flex-wrap">
      <span className="text-sm text-muted-foreground">Your annual tax:</span>
      <span className="font-semibold text-lg">
        {formatSEK(taxCalculation.annualTax)}
      </span>
      {isFigure(taxCalculation.effectiveTaxRate) && (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="text-xs text-muted-foreground cursor-help">
              ({formatPct(taxCalculation.effectiveTaxRate / 100, { decimals: 2 })}{" "}
              eff.)
            </span>
          </TooltipTrigger>
          <TooltipContent side="top" className="max-w-xs">
            Effective rate: annual tax as % of your capital.
          </TooltipContent>
        </Tooltip>
      )}
    </div>
  );
};
