import { expect, it } from "vitest";
import { TAX_YEARS, defaultTaxYear, iskKfTax } from "../swedishTax";

it("agrees with Skatteverket for every confirmed year", () => {
  expect(TAX_YEARS).toEqual([2025, 2026, 2027]);
  expect(iskKfTax(350000, 2025)).toBeCloseTo(1776);
  expect(iskKfTax(350000, 2026)).toBeCloseTo(532.5);
  expect(iskKfTax(350000, 2027)).toBeCloseTo(582);
  expect(iskKfTax(300000, 2027)).toBe(0);
});

it("starts with the current year, or the nearest confirmed one", () => {
  expect(defaultTaxYear(new Date(2026, 11, 25))).toBe(2026);
  expect(defaultTaxYear(new Date(2027, 0, 1))).toBe(2027);
  expect(defaultTaxYear(new Date(2031, 5, 1))).toBe(2027);
});

it("gives no figure for a year without confirmed rates", () => {
  expect(() => iskKfTax(350000, 2028)).toThrow(/2028/);
});
