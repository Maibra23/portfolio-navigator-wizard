import { cn } from "@/lib/utils";
import { formatPct } from "@/lib/format";
import { returnTone } from "@/lib/portfolioMetrics";
import { toneText } from "./tones";

interface YearlyReturnProps {
  compound: number;
  average: number;
  className?: string;
}

/** Compound yearly return as the main figure, with the average yearly return named beside it. */
export function YearlyReturn({ compound, average, className }: YearlyReturnProps) {
  return (
    <>
      <span className={cn("tabular block font-semibold leading-tight", toneText[returnTone(compound)], className)}>
        {formatPct(compound)}
      </span>
      <span className="block text-xs font-normal text-muted-foreground">
        Average yearly return {formatPct(average)}
      </span>
    </>
  );
}
