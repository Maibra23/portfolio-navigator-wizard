import type { ReactNode } from "react";
import { fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { STORAGE_KEY, usePortfolioState } from "@/hooks/usePortfolioState";
import type { AccountType } from "@/lib/swedishTax";
import { FinalizePortfolio } from "../FinalizePortfolio";
import { FiveYearProjectionChart } from "../FiveYearProjectionChart";
import { TaxComparisonChart } from "../TaxComparisonChart";
import { TaxEducationPanel } from "../TaxEducationPanel";
import { TaxFreeVisualization } from "../TaxFreeVisualization";
import { TaxSummaryCard } from "../TaxSummaryCard";
import { WhatIfCalculator } from "../WhatIfCalculator";

const show = (node: ReactNode) => render(<ThemeProvider><TooltipProvider>{node}</TooltipProvider></ThemeProvider>);
const text = () => document.body.textContent ?? "";

// A losing portfolio of 1 000 000 kr: the standard tax is due although the shares lost value
const result = (accountType: AccountType, annualTax: number) => ({
  accountType, taxYear: 2026, annualTax, effectiveTaxRate: annualTax / 10000,
  taxFreeLevel: accountType === "AF" ? null : 300000, afterTaxReturn: -0.1, details: {},
});
const lossResults = [result("ISK", 7455), result("KF", 7455), result("AF", 0)];

let projection: { status: number; body: unknown };
beforeEach(() => {
  localStorage.clear();
  projection = { status: 200, body: { years: [], optimistic: [], base: [], pessimistic: [] } };
  vi.stubGlobal("fetch", vi.fn(async (url: string, options?: RequestInit) => {
    const body = options?.body ? JSON.parse(String(options.body)) : {};
    const answer = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
    if (url.includes("tax/calculate")) return answer(lossResults.find((r) => r.accountType === body.accountType));
    if (url.includes("five-year")) return answer(projection.body, projection.status);
    if (url.includes("calculate-metrics"))
      return answer({ expectedReturn: -0.08, compoundReturn: -0.11, risk: 0.3, diversificationScore: 55, sharpeRatio: -0.4,
        totalAllocation: 100, stockCount: 3, validation: { isValid: true, canProceed: true, warnings: [] } });
    return answer({}, 404);
  }));
});
afterEach(() => vi.unstubAllGlobals());

it("explains the rates of the chosen year from the dated source", () => {
  show(<TaxEducationPanel initialCapital={350000} initialTaxYear={2027} />);
  expect(text()).toContain("3.88%");
  expect(text()).toContain("300 000 SEK".replace(/ /g, "\u00a0").replace("\u00a0SEK", " SEK"));
});

it("says how deposits and losses are taxed and what the figures leave out", () => {
  show(<TaxEducationPanel initialCapital={350000} initialTaxYear={2026} />);
  const page = text().replace(/\s+/g, " ");
  expect(page).toContain("deposits from July onwards count as half");
  expect(page).not.toContain("identically to ISK");
  fireEvent.mouseDown(screen.getByRole("tab", { name: /AF/ }));
  expect(text().replace(/\s+/g, " ")).toContain("70% of the rest against other tax (not included in the figures here)");
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Compare" }));
  expect(text()).toContain("assumes that the whole amount is in the account all year");
});

it("does not advise anyone to change the tax year", () => {
  show(<TaxFreeVisualization capital={200000} taxFreeLevel={150000} accountType="ISK" taxYear={2025} />);
  expect(text()).not.toMatch(/switching to tax year/i);
});

it("shows no effective rate when there is none", () => {
  show(<TaxSummaryCard isLoading={false} taxCalculation={{ ...result("AF", 3000), effectiveTaxRate: null }} />);
  expect(text()).toContain("3\u00a0000 SEK");
  expect(text()).not.toContain("0.00%");
});

it("does not call a loss in a share account a tax free ISK", () => {
  show(<TaxComparisonChart capital={1000000} taxYear={2026} compoundReturn={-0.11} selectedAccountType="ISK" data={lossResults} />);
  expect(text()).not.toMatch(/below the tax-free level/i);
  expect(text()).toContain("\u221211.0%");
  expect(text()).toMatch(/tax on funds is not included/i);
});

it("lets the tax calculator use every confirmed year and does not multiply one year by five", async () => {
  show(<WhatIfCalculator initialCapital={1000000} initialTaxYear={2026} compoundReturn={-0.11} />);
  expect(screen.getByRole("button", { name: /2027/ })).toBeInTheDocument();
  await screen.findAllByText(/7\s455 SEK/, undefined, { timeout: 3000 });
  expect(text()).not.toMatch(/5-year total/i);
  expect(text()).not.toMatch(/below tax-free level/i);
});

it("says in the tax step where the rates come from and that later years are not confirmed", async () => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({
    constructedPortfolio: ["AAA", "BBB", "CCC"].map((symbol, i) => ({ symbol, allocation: [50, 30, 20][i] })),
    taxSettings: { accountType: "AF", taxYear: 2026, courtagClass: "mini" },
  }));
  show(<FinalizePortfolio onComplete={() => {}} onPrev={() => {}} capital={1000000} riskProfile="moderate" initialTab="tax-cost" />);

  const source = await screen.findByTestId("tax-source");
  expect(source).toHaveTextContent("checked 2026-12-25");
  expect(source).toHaveTextContent("Rates after 2027 are not confirmed yet");
  expect(source.querySelector("a")?.href).toMatch(/^https:\/\/www\.skatteverket\.se\/.*2026/);
  await screen.findAllByText(/7\s455 SEK/, undefined, { timeout: 3000 });
  expect(text()).not.toMatch(/tax-free zone/i);
});

it("never restores a tax year without confirmed rates", () => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ taxSettings: { accountType: "ISK", taxYear: 2031, courtagClass: "mini" } }));
  expect([2025, 2026, 2027]).toContain(renderHook(() => usePortfolioState()).result.current.state.taxSettings.taxYear);
});

const chart = (accountType = "ISK") =>
  show(<FiveYearProjectionChart weights={{ AAA: 1 }} capital={100000} accountType={accountType} taxYear={2026}
    courtageClass="mini" expectedReturn={-0.08} risk={0.3} />);

it("shows which projection years rest on an assumption about tax", async () => {
  const path = Array.from({ length: 61 }, (_, i) => 100000 - i * 100);
  projection.body = { monthly_points: path.map((_, i) => i / 12), probability_loss: 60, probability_loss_20pct: 5, parameters: { num_simulations: 20000 },
    confidence_bands: Object.fromEntries(["p5", "p10", "p25", "p50", "p75", "p90", "p95"].map((band) => [band, path])),
    tax_assumption: "For 2028 to 2030 the projection assumes the same rates as in 2027." };
  chart("AF");
  expect(await screen.findByText(/For 2028 to 2030 the projection assumes/)).toBeInTheDocument();
  expect(text()).not.toMatch(/gains are realized each year/i);
});

it("passes on why a projection could not be made", async () => {
  projection = { status: 400, body: { detail: "There are no tax rates confirmed by Skatteverket for 2028 in this app." } };
  chart();
  expect(await screen.findByText(/no tax rates confirmed by Skatteverket for 2028/)).toBeInTheDocument();
});
