/**
 * STEG tariff and PROSOL constants — ONLY figures read from official STEG documents.
 * ---------------------------------------------------------------------------
 * Every entry carries the `source` it was read from and the `asOf` date of that source.
 * Retrieved: 2026-12-06. Nothing here is a "typical" or assumed value.
 *
 * NOT YET VERIFIED (deliberately absent; see STEG_OPEN_ITEMS): how tranches are applied to a bill,
 * the PROSOL subsidy and loan terms, kit prices, and the surplus-energy purchase / netting rules.
 * Do not add numbers for these without an official source the maintainers have opened.
 */

export interface SourcedValue<T> {
  readonly value: T;
  readonly source: string;
  /** Effective / publication date of the source (ISO date). */
  readonly asOf: string;
}

const TARIFF_PAGE = 'https://www.steg.com.tn/fr/page/les-tarifs-d%C3%A9lectricit%C3%A9';
const TARIFF_AS_OF = '2022-05-01'; // page header: "à compter du 01/05/2022 (Hors taxes)"
const PROSOL_MANUAL =
  'https://www.steg.com.tn/system/files/pdf/Manuel_des_procedures_STEG_Prosol_Elec_Economique_VF_Ao%C3%BBt_2024.pdf';
const PROSOL_AS_OF = '2024-08'; // manual file name "Version Finale, Août 2024" (page headers read "XX/XX/2024")

/** One monthly-consumption band of the residential low-voltage tariff, price excluding taxes. */
export interface ResidentialBand {
  readonly fromKwh: number;
  /** `null` = no upper bound. */
  readonly toKwh: number | null;
  readonly millimesPerKwh: number;
}

/** Residential BT energy prices, per monthly consumption band (millimes/kWh, hors taxes). */
export const RESIDENTIAL_BT_BANDS: SourcedValue<readonly ResidentialBand[]> = {
  value: [
    { fromKwh: 1, toKwh: 50, millimesPerKwh: 62 },
    { fromKwh: 51, toKwh: 100, millimesPerKwh: 96 },
    { fromKwh: 101, toKwh: 200, millimesPerKwh: 176 },
    { fromKwh: 201, toKwh: 300, millimesPerKwh: 218 },
    { fromKwh: 301, toKwh: 500, millimesPerKwh: 341 },
    { fromKwh: 501, toKwh: null, millimesPerKwh: 414 },
  ],
  source: TARIFF_PAGE,
  asOf: TARIFF_AS_OF,
};

/** Power fee (redevance de puissance) printed for the "tranche économique" (1 and 2 kVA) residential rows. */
export const POWER_FEE_ECONOMIC_MILLIMES_PER_KVA_MONTH: SourcedValue<number> = {
  value: 700,
  source: TARIFF_PAGE,
  asOf: TARIFF_AS_OF,
};

/** Municipal surtax, millimes per kWh (footnote 2). */
export const MUNICIPAL_SURTAX_MILLIMES_PER_KWH: SourcedValue<number> = { value: 5, source: TARIFF_PAGE, asOf: TARIFF_AS_OF };

/** FTE (energy transition fund) tax, millimes per kWh; not charged to BT économique clients consuming ≤ 100 kWh/month. */
export const FTE_TAX_MILLIMES_PER_KWH: SourcedValue<{ readonly millimes: number; readonly exemptEconomicUpToKwhMonth: number }> = {
  value: { millimes: 5, exemptEconomicUpToKwhMonth: 100 },
  source: TARIFF_PAGE,
  asOf: TARIFF_AS_OF,
};

/** Residential VAT on the energy price (footnote 1): 7 % up to 300 kWh/month, otherwise 13 %. Rate on residential power fees is not stated on the page. */
export const RESIDENTIAL_ENERGY_VAT: SourcedValue<{ readonly reducedPct: number; readonly reducedUpToKwhMonth: number; readonly standardPct: number }> = {
  value: { reducedPct: 7, reducedUpToKwhMonth: 300, standardPct: 13 },
  source: TARIFF_PAGE,
  asOf: TARIFF_AS_OF,
};

/** PROSOL Elec Économique — technical eligibility, from the STEG procedure manual. */
export const PROSOL_ECONOMIQUE_ELIGIBILITY: SourcedValue<{
  readonly annualConsumptionKwh: { readonly min: number; readonly max: number };
  readonly category1: { readonly overWc: number; readonly upToWc: number; readonly annualKwh: { readonly min: number; readonly max: number } };
  readonly category2: { readonly overWc: number; readonly upToWc: number; readonly annualKwh: { readonly min: number; readonly max: number } };
}> = {
  value: {
    annualConsumptionKwh: { min: 1200, max: 1800 },
    category1: { overWc: 570, upToWc: 1000, annualKwh: { min: 1200, max: 1600 } },
    category2: { overWc: 1000, upToWc: 1299, annualKwh: { min: 1601, max: 1800 } },
  },
  source: PROSOL_MANUAL,
  asOf: PROSOL_AS_OF,
};

/** Management and technical-reception fees per the manual: 40 + 7.6 + 50 + 9.5 DT, "107.100 DT TTC". */
export const PROSOL_ECONOMIQUE_STEG_FEES_DT_TTC: SourcedValue<number> = { value: 107.1, source: PROSOL_MANUAL, asOf: PROSOL_AS_OF };

/** What the app still needs from an official source before savings, injection and PROSOL payback can be computed. */
export const STEG_OPEN_ITEMS = [
  'How the monthly bands apply to a bill (whole consumption at the band price, or marginal tranches) and for which kVA group ("tranche normale", > 2 kVA).',
  'The bimonthly billing convention versus the monthly bands.',
  'PROSOL Elec subsidy amount (FTE / ANME) and loan terms (amount, rate, duration, repayment).',
  'Installed kit price for the PROSOL categories.',
  'Surplus-energy purchase price, or netting rule, for residential PV on the BT network (contract text not readable from the published avenant forms).',
] as const;
