import { render, screen, waitFor } from "@testing-library/react";
import { cloneElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Portfolio3PartVisualization } from "../Portfolio3PartVisualization";

// The chart needs a size, which the test browser does not have
vi.mock("recharts", async (original) => ({
  ...(await original<typeof import("recharts")>()),
  ResponsiveContainer: ({ children }: any) => cloneElement(children, { width: 600, height: 400 }),
}));

afterEach(() => vi.unstubAllGlobals());

const stocks = [
  { symbol: "UP", allocation: 40 },
  { symbol: "DOWN", allocation: 30 },
  { symbol: "GONE", allocation: 30 },
];

it("shows which share has no prices, and sends the compound return to the chart", async () => {
  const requests: any[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, options?: RequestInit) => {
    requests.push(JSON.parse(String(options?.body ?? "{}")));
    return new Response(JSON.stringify({
      scatter: {
        points: [{ label: "Selected Portfolio", risk: 0.2, returnValue: -0.1 }],
        tickerPoints: [
          { label: "Selected Portfolio", symbol: "UP", risk: 0.2, returnValue: 1.4 },
          { label: "Selected Portfolio", symbol: "DOWN", risk: 0.3, returnValue: -0.2 },
          { label: "Selected Portfolio", symbol: "GONE", risk: null, returnValue: null },
        ],
        palette: [], warnings: ["Price data is missing for GONE, so no figures are shown."], metadata: {},
      },
      correlation: { tickers: ["UP", "DOWN"], matrix: [[1, 0], [0, 1]], sectors: ["A", "B"], portfolioLabels: [] },
      sectorAllocation: { sectors: [], totalPercent: 100, warnings: [], metadata: {} },
    }), { status: 200 });
  }));
  render(
    <ThemeProvider><TooltipProvider>
      <Portfolio3PartVisualization selectedStocks={stocks} riskProfile="moderate" selectedPortfolioIndex={0} compactMode
        allRecommendations={[{ name: "Mine", description: "", allocations: stocks, expectedReturn: -0.05, compoundReturn: -0.1, risk: 0.2, diversificationScore: 50 }]} />
    </TooltipProvider></ThemeProvider>,
  );

  await screen.findByText(/Price data is missing for GONE/, undefined, { timeout: 3000 });
  await waitFor(() => expect(requests.at(-1).allRecommendations[0].compoundReturn).toBe(-0.1));

  // A loss of 10 % is as far below zero as a gain of 10 % is above it
  const position = (text: string) => {
    const tick = [...document.querySelectorAll(".recharts-yAxis .recharts-cartesian-axis-tick text")].find((t) => t.textContent === text);
    return Number(tick?.getAttribute("y"));
  };
  expect(position("-10.0%") - position("0.0%")).toBeCloseTo(position("0.0%") - position("10.0%"), 1);
});
