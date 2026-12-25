import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { PortfolioPerformance } from "@/components/wizard/PortfolioPerformance";
import { YearlyReturn } from "../YearlyReturn";

const performance = (over: object) =>
  render(
    <TooltipProvider>
      <PortfolioPerformance isLoading={false} error={null} onRetry={() => {}}
        metrics={{ expectedReturn: 0.1, compoundReturn: 0.08, risk: 0.2, diversificationScore: 60, sharpeRatio: 0.3, ...over }} />
    </TooltipProvider>,
  );

it.each([
  ["return", { expectedReturn: 1.3, compoundReturn: 1.2 }, "120.0%"],
  ["Sharpe ratio", { sharpeRatio: 4 }, "8.0%"],
])("shows the real figure with a warning when the %s is unusually high", (_, over, shown) => {
  performance(over);
  expect(screen.getByText(shown)).toBeInTheDocument();
  expect(screen.getByTestId("history-warning")).toHaveTextContent(/history says little about the future/i);
});

it("does not warn about ordinary figures or losses", () => {
  performance({ compoundReturn: -0.6, expectedReturn: -0.5 });
  expect(screen.queryByTestId("history-warning")).not.toBeInTheDocument();
});

it("warns beside a high yearly return wherever it is shown", () => {
  render(<YearlyReturn compound={0.7} average={0.8} />);
  expect(screen.getByText("70.0%")).toBeInTheDocument();
  expect(screen.getByText(/history says little about the future/i)).toBeInTheDocument();
});

it("names the currency of the returns", () => {
  render(<YearlyReturn compound={0.07} average={0.08} />);
  expect(screen.getByText(/Average yearly return 8\.0%/)).toHaveTextContent("both in US dollars");
});
