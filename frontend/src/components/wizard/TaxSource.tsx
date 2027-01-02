import { LATEST_TAX_YEAR, TAX_RATES_CHECKED_ON, ratesForYear } from "@/lib/swedishTax";

/** Where the tax rates come from, and what the tax figures leave out. */
export const TaxSource = ({ taxYear }: { taxYear: number }) => (
  <p className="text-xs text-muted-foreground" data-testid="tax-source">
    Tax rates for {taxYear}:{" "}
    <a href={ratesForYear(taxYear).source} target="_blank" rel="noreferrer" className="underline">
      Skatteverket
    </a>
    , checked {TAX_RATES_CHECKED_ON}. Rates after {LATEST_TAX_YEAR} are not confirmed yet.
    The tax for ISK and KF assumes that the whole amount is in the account all year. Money deposited later in the year
    gives a lower tax the first year.
  </p>
);

/** Shown wherever tax in a share and fund account (AF) is shown. */
export const FundTaxNote = () => (
  <>
    Tax on funds is not included, because every holding is treated as a share. For funds in an AF, 0.4% of the value
    on 1 January is taxed at 30% every year: 120 SEK per 100 000 SEK.
  </>
);
