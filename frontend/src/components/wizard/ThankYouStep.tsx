import { useEffect, useMemo, useRef } from "react";
import { formatSEK } from "@/lib/format";
import { Card, CardContent } from "@/components/ui/card";
import { StepCardHeader } from "@/components/wizard/StepCardHeader";
import { StepHeaderIcon } from "@/components/wizard/StepHeaderIcon";
import { Button } from "@/components/ui/button";
import { CheckCircle, ArrowLeft, RotateCcw } from "lucide-react";
import confetti from "canvas-confetti";

const CONFETTI_COLORS = [
  "#2563eb",
  "#3b82f6",
  "#16a34a",
  "#22c55e",
  "#6366f1",
  "#8b5cf6",
];

interface ThankYouStepProps {
  onBackToSummary: () => void;
  onStartOver: () => void;
  /** Optional, for the summary chips */
  capital?: number;
  riskProfile?: string | null;
}

/** Read-only peek at the finalized portfolio (saved by usePortfolioState) for the summary chips */
function readFinalizeSummary(): { holdings: string[]; account: string | null; taxYear: number | null } {
  try {
    const raw = localStorage.getItem("finalize_portfolio_state");
    if (!raw) return { holdings: [], account: null, taxYear: null };
    const parsed = JSON.parse(raw);
    const holdings = Array.isArray(parsed?.constructedPortfolio)
      ? parsed.constructedPortfolio.map((p: { symbol?: string }) => p?.symbol).filter(Boolean)
      : [];
    return {
      holdings,
      account: parsed?.taxSettings?.accountType ?? null,
      taxYear: parsed?.taxSettings?.taxYear ?? null,
    };
  } catch {
    return { holdings: [], account: null, taxYear: null };
  }
}

const titleCase = (v: string) =>
  v.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

export const ThankYouStep = ({
  onBackToSummary,
  onStartOver,
  capital,
  riskProfile,
}: ThankYouStepProps) => {
  const hasTriggeredConfetti = useRef(false);
  const summary = useMemo(readFinalizeSummary, []);
  const chips: { label: string; value: string }[] = [
    ...(riskProfile ? [{ label: "Risk profile", value: titleCase(riskProfile) }] : []),
    ...(capital && capital > 0 ? [{ label: "Investment", value: formatSEK(capital) }] : []),
    ...(summary.holdings.length > 0 ? [{ label: "Holdings", value: summary.holdings.join(", ") }] : []),
    ...(summary.account
      ? [{ label: "Account", value: summary.taxYear ? `${summary.account} \u00b7 ${summary.taxYear}` : summary.account }]
      : []),
  ];

  useEffect(() => {
    if (hasTriggeredConfetti.current) return;
    hasTriggeredConfetti.current = true;
    if (
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    )
      return;

    const fire = (options: confetti.Options) => {
      confetti({
        particleCount: 80,
        spread: 70,
        origin: { y: 0.6 },
        colors: CONFETTI_COLORS,
        ...options,
      });
    };
    fire({});
    const t2 = setTimeout(
      () =>
        fire({ particleCount: 50, spread: 100, origin: { x: 0.25, y: 0.6 } }),
      150,
    );
    const t3 = setTimeout(
      () =>
        fire({ particleCount: 50, spread: 100, origin: { x: 0.75, y: 0.6 } }),
      300,
    );
    return () => {
      clearTimeout(t2);
      clearTimeout(t3);
    };
  }, []);

  return (
    <div>
      <Card className="shadow-sm border-t-2 border-t-primary/30">
        <StepCardHeader
          icon={<StepHeaderIcon icon={CheckCircle} size="lg" />}
          title="Thank you"
          subtitle="You have completed the Portfolio Navigator Wizard. Your portfolio is set up and you can export your report anytime from the Tax & Summary step."
        />
        <CardContent className="text-center space-y-3 pt-0">
          {chips.length > 0 && (
            <ul className="flex flex-wrap justify-center gap-2" aria-label="Your portfolio summary">
              {chips.map((c) => (
                <li
                  key={c.label}
                  className="rounded-full border border-border bg-muted/50 px-3 py-1 text-xs"
                >
                  <span className="text-muted-foreground">{c.label}: </span>
                  <span className="tabular font-medium text-foreground">{c.value}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="text-sm md:text-base font-medium text-foreground">
            Good luck with your investments.
          </p>
          <div className="flex flex-col sm:flex-row gap-2 sm:justify-between pt-6">
            <Button
              variant="outline"
              onClick={onBackToSummary}
              className="gap-2 min-h-[44px]"
              aria-label="Back to Tax & Summary"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to summary
            </Button>
            <Button onClick={onStartOver} className="gap-2 min-h-[44px]" aria-label="Start wizard over">
              <RotateCcw className="h-4 w-4" />
              Start over
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
};
