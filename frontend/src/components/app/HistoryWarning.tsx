import { AlertTriangle } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { isUnusuallyHigh, type PortfolioFigures } from "@/lib/portfolioMetrics";

/** Real figures are never cut off. When they are unusually high, this says how to read them. */
export function HistoryWarning({ figures }: { figures: Array<Partial<PortfolioFigures> | null | undefined> }) {
  if (!figures.some((f) => f && isUnusuallyHigh(f))) return null;
  return (
    <Alert className="border-warning/40" data-testid="history-warning">
      <AlertTriangle className="h-4 w-4 text-warning" />
      <AlertDescription>
        Some of these figures are unusually high. They are shown exactly as calculated from past prices.
        History says little about the future, and results this high rarely last.
      </AlertDescription>
    </Alert>
  );
}
