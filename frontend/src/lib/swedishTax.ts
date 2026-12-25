import data from "@/data/swedishTaxRates.json";
import { isFigure, readApiError } from "@/lib/portfolioMetrics";

/** Confirmed rates. The same file as backend/config/swedish_tax_rates.json, checked by a test. */
interface YearRates {
  government_borrowing_rate: number;
  standard_rate: number;
  tax_free_level: number;
  source: string;
}

export type AccountType = "ISK" | "KF" | "AF";

export const TAX_RATES_CHECKED_ON = data.checked_on;
export const CAPITAL_TAX_RATE = data.capital_tax_rate;
const RATES: Record<string, YearRates> = data.isk_kf;
export const TAX_YEARS = Object.keys(RATES).map(Number).sort();
export const LATEST_TAX_YEAR = TAX_YEARS[TAX_YEARS.length - 1];

export function ratesForYear(year: number): YearRates {
  const rates = RATES[year];
  if (!rates) throw new Error(`There are no tax rates confirmed by Skatteverket for ${year}.`);
  return rates;
}

export function iskKfTax(capital: number, year: number): number {
  const rates = ratesForYear(year);
  return Math.max(0, capital - rates.tax_free_level) * rates.standard_rate * CAPITAL_TAX_RATE;
}

/** The current year when its rates are confirmed, otherwise the nearest confirmed year. */
export function defaultTaxYear(today = new Date()): number {
  return Math.min(Math.max(today.getFullYear(), TAX_YEARS[0]), LATEST_TAX_YEAR);
}

/** The parts of the answer from /tax/calculate that the app shows. */
export interface TaxResult {
  accountType: AccountType;
  taxYear: number;
  annualTax: number;
  /** Tax in percent of the capital, null when it is unknown */
  effectiveTaxRate: number | null;
  taxFreeLevel?: number | null;
}

/** Yearly tax in all three account types. For AF the example sells one year of return. */
export function fetchTaxComparison(capital: number, taxYear: number, compoundReturn: number): Promise<TaxResult[]> {
  return Promise.all(
    (["ISK", "KF", "AF"] as const).map(async (accountType) => {
      const response = await fetch("/api/v1/portfolio/tax/calculate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accountType,
          taxYear,
          portfolioValue: capital,
          ...(accountType === "AF" && { realizedGains: capital * compoundReturn }),
        }),
      });
      if (!response.ok) throw new Error(await readApiError(response, "The tax could not be calculated."));
      const result: TaxResult = await response.json();
      if (!isFigure(result.annualTax)) throw new Error("The server did not return a tax figure.");
      return result;
    }),
  );
}
