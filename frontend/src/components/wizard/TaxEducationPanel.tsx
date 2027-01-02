import React, { useState, useMemo, useEffect } from "react";
import { formatSEK } from "@/lib/format";
import { CAPITAL_TAX_RATE, TAX_YEARS, defaultTaxYear, iskKfTax, ratesForYear } from "@/lib/swedishTax";
import { FundTaxNote, TaxSource } from "./TaxSource";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { BookOpen, Scale, Plus, X, ChevronDown, Info } from "lucide-react";

const DEFAULT_CAPITAL = 400000;
const DEFAULT_RETURNS_PCT = [1, 3, 5, 7, 10];
const MAX_RETURN_ROWS = 5;

type BestAccount = "ISK" | "KF" | "AF";

function buildIskAfTableRows(
  capital: number,
  taxYear: number,
  returnPcts: number[],
) {
  const iskTax = Math.round(iskKfTax(capital, taxYear));
  const kfTax = iskTax; // KF uses same calculation as ISK
  const sorted = [...returnPcts]
    .filter((p) => p > 0 && p <= 100)
    .sort((a, b) => a - b);
  return sorted.map((pct) => {
    const gain = (capital * pct) / 100;
    const afTax = Math.round(gain * CAPITAL_TAX_RATE);
    const bestTax = Math.min(iskTax, kfTax, afTax);
    const worstTax = Math.max(iskTax, kfTax, afTax);
    const savings = worstTax - bestTax;
    const bestAccount: BestAccount = afTax <= bestTax ? "AF" : "ISK"; // ISK/KF tie, so we use ISK when schablon wins
    return { pct, gain, iskTax, kfTax, afTax, savings, bestAccount };
  });
}

export interface TaxEducationPanelProps {
  /** Pre-fill capital in the ISK vs AF table (e.g. user's portfolio capital). */
  initialCapital?: number;
  /** Pre-fill tax year in the ISK vs AF table. */
  initialTaxYear?: number;
  /** When true, render without outer Card (for embedding inside another card). */
  embedded?: boolean;
}

export const TaxEducationPanel: React.FC<TaxEducationPanelProps> = ({
  initialCapital,
  initialTaxYear = defaultTaxYear(),
  embedded = false,
}) => {
  const [tableCapital, setTableCapital] = useState<number>(
    initialCapital ?? DEFAULT_CAPITAL,
  );
  const [tableTaxYear, setTableTaxYear] = useState(initialTaxYear);
  const [returnPcts, setReturnPcts] = useState<number[]>(DEFAULT_RETURNS_PCT);
  const [customReturnInput, setCustomReturnInput] = useState<string>("");

  useEffect(() => {
    if (initialCapital != null && initialCapital > 0)
      setTableCapital(initialCapital);
  }, [initialCapital]);
  useEffect(() => {
    setTableTaxYear(initialTaxYear);
  }, [initialTaxYear]);

  const rows = useMemo(
    () => buildIskAfTableRows(tableCapital, tableTaxYear, returnPcts),
    [tableCapital, tableTaxYear, returnPcts],
  );

  const addReturn = () => {
    if (returnPcts.length >= MAX_RETURN_ROWS) return;
    const val = parseFloat(customReturnInput.replace(",", "."));
    if (
      !Number.isNaN(val) &&
      val > 0 &&
      val <= 100 &&
      !returnPcts.includes(val)
    ) {
      setReturnPcts((prev) => [...prev, val].sort((a, b) => a - b));
      setCustomReturnInput("");
    }
  };

  const atMaxReturnRows = returnPcts.length >= MAX_RETURN_ROWS;

  const removeReturn = (pct: number) => {
    setReturnPcts((prev) => prev.filter((p) => p !== pct));
  };

  const rates = ratesForYear(tableTaxYear);
  const schablonPctDisplay = (rates.standard_rate * 100).toFixed(2);
  const taxFreeDisplay = formatSEK(rates.tax_free_level);

  const inner = (
    <Tabs defaultValue="isk-kf" className="w-full">
      <TabsList className="grid w-full grid-cols-3 h-9">
        <TabsTrigger value="isk-kf" className="text-xs">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-5 h-5 bg-accent/20 rounded-full flex items-center justify-center text-[9px] font-bold text-foreground">
              ISK
            </span>
            ISK / KF
          </span>
        </TabsTrigger>
        <TabsTrigger value="af" className="text-xs">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-5 h-5 bg-primary/20 rounded-full flex items-center justify-center text-[9px] font-bold text-foreground">
              AF
            </span>
            AF
          </span>
        </TabsTrigger>
        <TabsTrigger value="compare" className="text-xs">
          <span className="inline-flex items-center gap-1.5">
            <Scale className="h-3.5 w-3.5" />
            Compare
          </span>
        </TabsTrigger>
      </TabsList>

      {/* ── ISK / KF Tab ── */}
      <TabsContent value="isk-kf" className="mt-3 space-y-3">
        {/* Glossary */}
        <div className="bg-primary/10 border border-primary/20 rounded-lg p-3 text-xs space-y-1.5">
          <div className="flex items-center gap-1.5 font-semibold text-foreground">
            <Info className="h-3.5 w-3.5" />
            Key terms
          </div>
          <ul className="space-y-1 text-muted-foreground">
            <li>
              <strong>Schablonrantan</strong> (standard interest rate) -- Set
              annually by the government: statslanerantan + 1 pp. For{" "}
              {tableTaxYear}: <strong>{schablonPctDisplay}%</strong>. Determined
              by Riksgalden (Swedish National Debt Office).
            </li>
            <li>
              <strong>Schablonintakt</strong> (imputed income) -- A notional
              (deemed) income: taxable capital x schablonrantan. Not real
              income; it is the amount that gets taxed at 30%.
            </li>
            <li>
              <strong>Skattefritt grundavdrag</strong> (tax-free threshold) --
              Capital below this level is exempt from ISK/KF tax. {tableTaxYear}
              : {taxFreeDisplay}.
            </li>
          </ul>
        </div>

        {/* ISK description */}
        <div className="bg-card rounded-lg border border-border p-3 space-y-2">
          <p className="text-xs font-semibold text-foreground">
            ISK (Investeringssparkonto) -- Investment Savings Account
          </p>
          <p className="text-xs text-muted-foreground">
            Uses <strong>schablonbeskattning</strong>: you pay a fixed tax based
            on capital value, regardless of actual gains. Tax = (Capital -
            tax-free threshold) x schablonrantan x 30%.
          </p>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div>
              <p className="font-medium text-foreground mb-0.5">Advantages</p>
              <ul className="list-disc ml-4 space-y-0.5 text-muted-foreground">
                <li>Simple, predictable taxation</li>
                <li>No transaction tracking needed</li>
                <li>Great when returns exceed the schablonrantan</li>
                <li>
                  Tax-free level: {taxFreeDisplay} ({tableTaxYear})
                </li>
              </ul>
            </div>
            <div>
              <p className="font-medium text-destructive mb-0.5">
                Disadvantages
              </p>
              <ul className="list-disc ml-4 space-y-0.5 text-muted-foreground">
                <li>Pay tax even on losses</li>
                <li>Cannot deduct losses against other income</li>
              </ul>
            </div>
          </div>
        </div>

        {/* KF note */}
        <div className="bg-card rounded-lg border border-border p-3 space-y-1">
          <p className="text-xs font-semibold text-foreground">
            KF (Kapitalforsakring) -- Capital Insurance
          </p>
          <p className="text-xs text-muted-foreground">
            Taxed with the <strong>same rate and tax-free level as ISK</strong>, but
            the capital is counted differently when you deposit during the year. ISK:
            the value at the start of each quarter plus the deposits of the year,
            divided by four. KF: the value on 1 January plus deposits, where deposits
            from July onwards count as half. Another difference: KF includes{" "}
            <strong>life insurance protection</strong> -- beneficiaries receive
            the portfolio value directly, bypassing the estate. Choose KF for
            inheritance/estate-planning needs.
          </p>
        </div>

        {/* Guidance callout */}
        <p className="text-[11px] text-muted-foreground bg-muted/50 rounded px-2.5 py-1.5 border border-border">
          ISK and KF usually cost less tax when your compound yearly return is higher than the
          schablonränta ({schablonPctDisplay}%). Below the tax-free threshold
          ({taxFreeDisplay} in {tableTaxYear}), ISK/KF tax is zero.
        </p>
      </TabsContent>

      {/* ── AF Tab ── */}
      <TabsContent value="af" className="mt-3 space-y-3">
        <div className="bg-card rounded-lg border border-border p-3 space-y-2">
          <p className="text-xs font-semibold text-foreground">
            AF (Aktie- och Fondkonto) -- Stock & Fund Account
          </p>
          <p className="text-xs text-muted-foreground">
            Uses <strong>traditional capital gains taxation</strong>: 30% tax on
            realized gains (when you sell) and on dividends. No tax until you
            sell.
          </p>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div>
              <p className="font-medium text-foreground mb-0.5">Advantages</p>
              <ul className="list-disc ml-4 space-y-0.5 text-muted-foreground">
                <li>Tax only on realized gains</li>
                <li>No tax while holding long-term</li>
                <li>
                  Losses deductible against gains on shares the same year, and 70% of the
                  rest against other tax (not included in the figures here)
                </li>
                <li>Good for buy-and-hold strategies</li>
              </ul>
            </div>
            <div>
              <p className="font-medium text-destructive mb-0.5">
                Disadvantages
              </p>
              <ul className="list-disc ml-4 space-y-0.5 text-muted-foreground">
                <li>Must track every transaction</li>
                <li>30% on dividends (withheld automatically)</li>
                <li>Funds: 0.12% of the value every year (0.4% x 30%)</li>
                <li>More admin for tax filing</li>
                <li>Rebalancing triggers taxable events</li>
              </ul>
            </div>
          </div>
        </div>

        <div className="bg-muted/50 border border-border rounded-lg p-2.5 text-[11px]">
          <p className="font-semibold text-foreground mb-0.5">
            Note for this wizard
          </p>
          <p className="text-muted-foreground">
            The five year projection shows AF values as if everything is sold at
            that date, with 30% tax on the gain. <FundTaxNote />
          </p>
        </div>

        <p className="text-[11px] text-muted-foreground bg-muted/50 rounded px-2.5 py-1.5 border border-border">
          AF is generally better for long-term buy-and-hold with infrequent
          trading, or when you expect returns lower than the schablonrantan and
          want to defer tax.
        </p>
      </TabsContent>

      {/* ── Compare Tab ── */}
      <TabsContent value="compare" className="mt-3 space-y-2">
        <div className="text-[11px] text-muted-foreground">
          ISK/KF: fixed annual tax (schablonbeskattning); AF: 30% of gains.
          Adjust capital, tax year or returns below. Max {MAX_RETURN_ROWS}{" "}
          return rows. <TaxSource taxYear={tableTaxYear} />
        </div>

        {/* Inputs */}
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-foreground">
              Capital (SEK)
            </label>
            <Input
              type="number"
              min={10000}
              max={10000000}
              step={10000}
              value={tableCapital}
              onChange={(e) => {
                const v = parseInt(e.target.value, 10);
                if (!Number.isNaN(v) && v >= 0) setTableCapital(v);
              }}
              className="h-8 text-xs"
            />
          </div>
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-foreground">
              Tax year
            </label>
            <select
              className="w-full h-8 rounded-md border border-input bg-background px-2 text-xs"
              value={tableTaxYear}
              onChange={(e) =>
                setTableTaxYear(parseInt(e.target.value, 10))
              }
            >
              {TAX_YEARS.map((year) => (
                <option key={year} value={year}>
                  {year} ({ratesForYear(year).tax_free_level / 1000}k tax-free)
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Return rows */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium text-foreground">
            Return rows (%):
          </span>
          <div className="flex flex-wrap gap-1">
            {returnPcts.map((pct) => (
              <span
                key={pct}
                className="inline-flex items-center gap-0.5 rounded bg-muted px-1.5 py-0.5 text-[11px]"
              >
                {pct}%
                <button
                  type="button"
                  onClick={() => removeReturn(pct)}
                  className="rounded p-0.5 hover:bg-muted-foreground/20"
                  aria-label={`Remove ${pct}%`}
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </span>
            ))}
          </div>
          <div className="flex gap-1 items-center">
            <Input
              type="number"
              min={0.1}
              max={100}
              step={0.5}
              placeholder="e.g. 4"
              value={customReturnInput}
              onChange={(e) => setCustomReturnInput(e.target.value)}
              onKeyDown={(e) =>
                e.key === "Enter" && (e.preventDefault(), addReturn())
              }
              className="h-7 w-16 text-[11px]"
              disabled={atMaxReturnRows}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={addReturn}
              className="h-7 px-1.5 gap-0.5 text-[11px]"
              disabled={atMaxReturnRows}
            >
              <Plus className="h-2.5 w-2.5" />
              Add
            </Button>
          </div>
          {atMaxReturnRows && (
            <span className="text-[10px] text-muted-foreground">
              Max {MAX_RETURN_ROWS} rows. Remove one to add another.
            </span>
          )}
        </div>

        {/* Comparison table */}
        <div className="overflow-x-auto rounded-md border border-border">
          <table className="w-full text-[11px] border-collapse">
            <caption className="sr-only">
              Tax cost ISK vs. KF vs. AF at different returns,{" "}
              {formatSEK(tableCapital)}
            </caption>
            <thead>
              <tr className="bg-muted border-b border-border">
                <th className="text-left p-1.5 font-semibold">Return (%)</th>
                <th className="text-right p-1.5 font-semibold">Gain (SEK)</th>
                <th className="text-right p-1.5 font-semibold">ISK (fixed)</th>
                <th className="text-right p-1.5 font-semibold">KF (fixed)</th>
                <th className="text-right p-1.5 font-semibold">AF (30%)</th>
                <th className="text-right p-1.5 font-semibold">Savings</th>
                <th className="text-center p-1.5 font-semibold">Best</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => {
                const savingsColor =
                  row.bestAccount === "AF"
                    ? "text-destructive bg-destructive/10"
                    : "text-foreground bg-accent/10";
                const bestBadgeColor =
                  row.bestAccount === "AF"
                    ? "text-primary bg-primary/10"
                    : "text-foreground bg-accent/10";
                return (
                  <tr
                    key={`${row.pct}-${i}`}
                    className={i % 2 === 0 ? "bg-card" : "bg-muted/30"}
                  >
                    <td className="p-1.5">
                      {row.pct}%
                    </td>
                    <td className="p-1.5 text-right">
                      {formatSEK(row.gain)}
                    </td>
                    <td className="p-1.5 text-right">
                      {formatSEK(row.iskTax)}
                    </td>
                    <td className="p-1.5 text-right">
                      {formatSEK(row.kfTax)}
                    </td>
                    <td className="p-1.5 text-right">
                      {formatSEK(row.afTax)}
                    </td>
                    <td className="p-1.5 text-right">
                      <span
                        className={`inline-block rounded px-1 font-medium ${row.savings === 0 ? "text-muted-foreground" : savingsColor}`}
                      >
                        {row.savings === 0
                          ? "0 SEK"
                          : `+ ${formatSEK(row.savings)}`}
                      </span>
                    </td>
                    <td className="p-1.5 text-center">
                      <span
                        className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold ${bestBadgeColor}`}
                      >
                        {row.bestAccount}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Collapsible math explanation with Swedish terms */}
        {rows.length > 0 &&
          (() => {
            const taxFreeLevel = rates.tax_free_level;
            const taxableCapital = Math.max(0, tableCapital - taxFreeLevel);
            const imputedIncome = Math.round(
              taxableCapital * rates.standard_rate,
            );
            const iskTax = Math.round(iskKfTax(tableCapital, tableTaxYear));
            const maxReturnPct = Math.max(...returnPcts);
            const gainAtMax = (tableCapital * maxReturnPct) / 100;
            const afTaxAtMax = Math.round(gainAtMax * CAPITAL_TAX_RATE);
            return (
              <Collapsible className="group mt-1 rounded-md border border-border">
                <CollapsibleTrigger className="flex w-full items-center justify-between px-3 py-2 text-left text-[11px] font-medium hover:bg-muted/50">
                  <span>
                    How the math works (capital{" "}
                    {formatSEK(tableCapital)}, highest return{" "}
                    {maxReturnPct}%)
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 transition-transform duration-200 group-data-[state=open]:rotate-180" />
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <div className="border-t border-border bg-muted/20 px-3 py-2 text-[11px] text-muted-foreground space-y-2">
                    <p className="font-medium text-foreground">
                      Capital = {formatSEK(tableCapital)}, Tax
                      year {tableTaxYear} (skattefritt grundavdrag:{" "}
                      {formatSEK(taxFreeLevel)}),
                      schablonrantan: {schablonPctDisplay}%.
                    </p>
                    <p>
                      <strong>ISK / KF:</strong> Taxable ={" "}
                      {tableCapital.toLocaleString("sv-SE")} -{" "}
                      {taxFreeLevel.toLocaleString("sv-SE")} ={" "}
                      {formatSEK(taxableCapital)}.
                      Schablonintakt (imputed income) ={" "}
                      {taxableCapital.toLocaleString("sv-SE")} x {schablonPctDisplay}%
                      = {formatSEK(imputedIncome)}. Tax ={" "}
                      {imputedIncome.toLocaleString("sv-SE")} x 30% ={" "}
                      <strong>{formatSEK(iskTax)}</strong>{" "}
                      (same every row).
                    </p>
                    <p>
                      <strong>AF at {maxReturnPct}%:</strong> Gain ={" "}
                      {tableCapital.toLocaleString("sv-SE")} x {maxReturnPct}% ={" "}
                      {formatSEK(gainAtMax)}. Tax = 30% x{" "}
                      {gainAtMax.toLocaleString("sv-SE")} ={" "}
                      <strong>{formatSEK(afTaxAtMax)}</strong>.
                    </p>
                    <p>
                      <strong>Savings:</strong> For each row: highest tax -
                      lowest tax = the amount saved by choosing the best
                      account.
                    </p>
                  </div>
                </CollapsibleContent>
              </Collapsible>
            );
          })()}
      </TabsContent>
    </Tabs>
  );

  if (embedded) {
    return (
      <div className="border-t border-border pt-4 mt-4">
        <p className="text-xs font-semibold text-muted-foreground mb-2">
          Swedish Investment Taxation — ISK/KF vs AF
        </p>
        {inner}
      </div>
    );
  }

  return (
    <Card className="bg-muted border border-border">
      <CardHeader className="pb-3">
        <CardTitle className="text-base flex items-center gap-2">
          <BookOpen className="h-5 w-5 text-primary" />
          Swedish Investment Taxation
        </CardTitle>
        <p className="text-xs text-muted-foreground mt-0.5">
          How ISK, KF and AF accounts are taxed differently
        </p>
      </CardHeader>
      <CardContent className="pt-0">{inner}</CardContent>
    </Card>
  );
};
