import { Info } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";

interface MarketPortfolioCautionProps {
  results?: {
    market_optimized_portfolio?: { optimized_portfolio?: { caution?: string } } | null;
    optimization_metadata?: {
      recommendation?: string;
      comparedOverSharedMonths?: boolean;
      sharedMonths?: number | null;
    };
  } | null;
}

// Below this the period is short because of the user's own shares: the backend
// lets a new share in only when it shares this many months, or as many as they do.
const FULL_PERIOD_MONTHS = 120;

/**
 * How the market portfolio was put together, shown wherever it is offered. Its
 * shares are picked on the same months its figures describe, so the figures
 * flatter the choice. The wording comes from the backend so the page and the
 * figures cannot drift apart.
 */
export function MarketPortfolioCaution({ results }: MarketPortfolioCautionProps) {
  const caution = results?.market_optimized_portfolio?.optimized_portfolio?.caution;
  if (!caution) return null;
  const about = results?.optimization_metadata;
  const months = about?.comparedOverSharedMonths ? about.sharedMonths : null;
  return (
    <Alert data-testid="market-portfolio-caution">
      <Info className="h-4 w-4" />
      <AlertDescription>
        <span className="font-medium">
          {about?.recommendation === "market"
            ? "About the portfolio suggested here: "
            : "About the market portfolio: "}
        </span>
        {caution}
        {months ? ` The three portfolios are compared over the ${months} months they all share.` : null}
        {months && months < FULL_PERIOD_MONTHS
          ? " That is a short period, because your own shares have few months in common, so the figures say less than usual."
          : null}
      </AlertDescription>
    </Alert>
  );
}
