import { useEffect, useRef, useState } from "react";
import { fetchPortfolioMetrics, type Allocation, type PortfolioMetrics } from "@/lib/portfolioMetrics";

/** Real figures for exactly these holdings, or the reason why there are none. */
export function usePortfolioMetrics(allocations: Allocation[], riskProfile: string) {
  const [metrics, setMetrics] = useState<PortfolioMetrics | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const latest = useRef(allocations);
  latest.current = allocations;

  const total = allocations.reduce((sum, a) => sum + a.allocation, 0);
  const holdings =
    allocations.length > 0 && Math.abs(total - 100) < 0.1
      ? allocations.map((a) => `${a.symbol}:${a.allocation}`).join(",")
      : "";

  useEffect(() => {
    setMetrics(null);
    setError(null);
    if (!holdings) return;
    const controller = new AbortController();
    const timeoutId = setTimeout(async () => {
      try {
        const answer = await fetchPortfolioMetrics(latest.current, riskProfile, controller.signal);
        if (!controller.signal.aborted) setMetrics(answer.metrics);
      } catch (e) {
        if (controller.signal.aborted) return;
        setError(e instanceof Error ? e.message : "The portfolio figures could not be calculated.");
      }
    }, 400);
    return () => {
      clearTimeout(timeoutId);
      controller.abort();
    };
  }, [holdings, riskProfile, attempt]);

  return { metrics, error, retry: () => setAttempt((n) => n + 1) };
}
