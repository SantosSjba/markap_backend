/**
 * Parámetros tributarios con vigencia (Perú). Espejo de la semilla de la
 * migración 20261201110000_contabilidad_tax_compliance: la base de datos manda;
 * estas constantes son el respaldo cuando la tabla aún no existe o está vacía
 * y la referencia de las pruebas unitarias.
 */

export const CONTABILIDAD_TAX_REGIME = {
  GENERAL: 'GENERAL',
  RMT: 'RMT',
  RER: 'RER',
} as const;

export type ContabilidadTaxRegimeCode =
  (typeof CONTABILIDAD_TAX_REGIME)[keyof typeof CONTABILIDAD_TAX_REGIME];

export const CONTABILIDAD_IGV_RATE_KIND = {
  STANDARD: 'STANDARD',
  REDUCED_MYPE: 'REDUCED_MYPE',
} as const;

/** Modo de tasa IGV configurado por la empresa (ContabilidadAppSettings.igvRateMode). */
export const CONTABILIDAD_IGV_RATE_MODE = {
  LEGAL: 'LEGAL',
  REDUCED_MYPE: 'REDUCED_MYPE',
  CUSTOM: 'CUSTOM',
} as const;

export const CONTABILIDAD_IGV_RATE_MODE_LABELS: Record<string, string> = {
  LEGAL: 'Tasa legal vigente (IGV + IPM)',
  REDUCED_MYPE: 'Tasa reducida MYPE restaurantes y hoteles',
  CUSTOM: 'Tasa personalizada',
};

export interface ContabilidadUitRow {
  year: number;
  amount: number;
  legalReference?: string | null;
}

export interface ContabilidadIgvRateRow {
  rateKind: string;
  /** AAAA-MM-DD */
  validFrom: string;
  igvPercent: number;
  ipmPercent: number;
  legalReference?: string | null;
}

export interface ContabilidadRegimeParameterRow {
  regime: string;
  /** AAAA-MM-DD */
  validFrom: string;
  annualRatePercent: number | null;
  reducedBracketRatePercent: number | null;
  reducedBracketLimitUit: number | null;
  advanceMinimumPercent: number | null;
  advanceReducedPercent: number | null;
  advanceReducedLimitUit: number | null;
  monthlyFinalRatePercent: number | null;
  incomeLimitUit: number | null;
  incomeLimitAmount: number | null;
  hasAnnualReturn: boolean;
  legalReference?: string | null;
}

export interface ContabilidadTaxParameterTables {
  uit: ContabilidadUitRow[];
  igvRates: ContabilidadIgvRateRow[];
  regimes: ContabilidadRegimeParameterRow[];
}

export const CONTABILIDAD_DEFAULT_UIT_VALUES: ContabilidadUitRow[] = [
  { year: 2024, amount: 5150, legalReference: 'DS 309-2023-EF' },
  { year: 2025, amount: 5350, legalReference: 'DS 260-2024-EF' },
  { year: 2026, amount: 5500, legalReference: 'DS 301-2025-EF' },
];

export const CONTABILIDAD_DEFAULT_IGV_RATES: ContabilidadIgvRateRow[] = [
  {
    rateKind: 'STANDARD',
    validFrom: '2011-03-01',
    igvPercent: 16,
    ipmPercent: 2,
    legalReference: 'Ley 29666',
  },
  {
    rateKind: 'STANDARD',
    validFrom: '2026-01-01',
    igvPercent: 15.5,
    ipmPercent: 2.5,
    legalReference: 'Ley 32387',
  },
  {
    rateKind: 'STANDARD',
    validFrom: '2027-01-01',
    igvPercent: 15,
    ipmPercent: 3,
    legalReference: 'Ley 32387',
  },
  {
    rateKind: 'STANDARD',
    validFrom: '2028-01-01',
    igvPercent: 14.5,
    ipmPercent: 3.5,
    legalReference: 'Ley 32387',
  },
  {
    rateKind: 'STANDARD',
    validFrom: '2029-01-01',
    igvPercent: 14,
    ipmPercent: 4,
    legalReference: 'Ley 32387',
  },
  {
    rateKind: 'REDUCED_MYPE',
    validFrom: '2026-01-01',
    igvPercent: 8,
    ipmPercent: 2.5,
    legalReference: 'Ley 31556 / Ley 32219',
  },
  {
    rateKind: 'REDUCED_MYPE',
    validFrom: '2027-01-01',
    igvPercent: 12,
    ipmPercent: 3,
    legalReference: 'Ley 31556 / Ley 32219',
  },
  {
    rateKind: 'REDUCED_MYPE',
    validFrom: '2028-01-01',
    igvPercent: 14.5,
    ipmPercent: 3.5,
    legalReference: 'Ley 31556 / Ley 32219',
  },
  {
    rateKind: 'REDUCED_MYPE',
    validFrom: '2029-01-01',
    igvPercent: 14,
    ipmPercent: 4,
    legalReference: 'Ley 31556 / Ley 32219',
  },
];

export const CONTABILIDAD_DEFAULT_REGIME_PARAMETERS: ContabilidadRegimeParameterRow[] =
  [
    {
      regime: 'GENERAL',
      validFrom: '2017-01-01',
      annualRatePercent: 29.5,
      reducedBracketRatePercent: null,
      reducedBracketLimitUit: null,
      advanceMinimumPercent: 1.5,
      advanceReducedPercent: null,
      advanceReducedLimitUit: null,
      monthlyFinalRatePercent: null,
      incomeLimitUit: null,
      incomeLimitAmount: null,
      hasAnnualReturn: true,
      legalReference: 'TUO LIR art. 55 y 85',
    },
    {
      regime: 'RMT',
      validFrom: '2017-01-01',
      annualRatePercent: 29.5,
      reducedBracketRatePercent: 10,
      reducedBracketLimitUit: 15,
      advanceMinimumPercent: 1.5,
      advanceReducedPercent: 1,
      advanceReducedLimitUit: 300,
      monthlyFinalRatePercent: null,
      incomeLimitUit: 1700,
      incomeLimitAmount: null,
      hasAnnualReturn: true,
      legalReference: 'DL 1269',
    },
    {
      regime: 'RER',
      validFrom: '2017-01-01',
      annualRatePercent: null,
      reducedBracketRatePercent: null,
      reducedBracketLimitUit: null,
      advanceMinimumPercent: null,
      advanceReducedPercent: null,
      advanceReducedLimitUit: null,
      monthlyFinalRatePercent: 1.5,
      incomeLimitUit: null,
      incomeLimitAmount: 525000,
      hasAnnualReturn: false,
      legalReference: 'TUO LIR cap. XV',
    },
  ];

export const CONTABILIDAD_DEFAULT_TAX_TABLES: ContabilidadTaxParameterTables = {
  uit: CONTABILIDAD_DEFAULT_UIT_VALUES,
  igvRates: CONTABILIDAD_DEFAULT_IGV_RATES,
  regimes: CONTABILIDAD_DEFAULT_REGIME_PARAMETERS,
};
