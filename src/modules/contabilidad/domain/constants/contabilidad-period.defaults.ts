export const CONTABILIDAD_PERIOD_STATUS = {
  OPEN: 'OPEN',
  CLOSED: 'CLOSED',
} as const;

export type ContabilidadPeriodStatus =
  (typeof CONTABILIDAD_PERIOD_STATUS)[keyof typeof CONTABILIDAD_PERIOD_STATUS];

export const CONTABILIDAD_PERIOD_STATUS_LABELS: Record<
  ContabilidadPeriodStatus,
  string
> = {
  OPEN: 'Abierto',
  CLOSED: 'Cerrado',
};

export const CONTABILIDAD_MONTH_LABELS: Record<number, string> = {
  1: 'Enero',
  2: 'Febrero',
  3: 'Marzo',
  4: 'Abril',
  5: 'Mayo',
  6: 'Junio',
  7: 'Julio',
  8: 'Agosto',
  9: 'Septiembre',
  10: 'Octubre',
  11: 'Noviembre',
  12: 'Diciembre',
};

/** Nombre visible de un periodo, p. ej. «Octubre 2026». */
export function contabilidadPeriodLabel(year: number, month: number): string {
  return `${CONTABILIDAD_MONTH_LABELS[month] ?? month} ${year}`;
}

/** Último día del periodo en formato AAAA-MM-DD. */
export function contabilidadPeriodLastDay(year: number, month: number): string {
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
}

/** Longitud mínima del motivo de reapertura. */
export const CONTABILIDAD_REOPEN_REASON_MIN_LENGTH = 10;

/** Años válidos para crear periodos. */
export const CONTABILIDAD_PERIOD_YEAR_RANGE = { min: 2000, max: 2100 } as const;

export const CONTABILIDAD_DEFAULT_COST_CENTERS = [
  { code: 'ADM', name: 'Administración' },
  { code: 'VTA', name: 'Ventas' },
  { code: 'PRD', name: 'Producción' },
] as const;

/** Ítems del checklist de cierre. */
export const CONTABILIDAD_CLOSING_CHECK_IDS = {
  PERIOD_OPEN: 'period_open',
  SEQUENTIAL_ORDER: 'sequential_order',
  NO_DRAFT_ENTRIES: 'no_draft_entries',
  NO_UNBALANCED: 'no_unbalanced',
  TRIAL_BALANCE: 'trial_balance',
  BANK_RECONCILIATION: 'bank_reconciliation',
  FX_REVALUATION: 'fx_revaluation',
  ANNUAL_CLOSE: 'annual_close',
} as const;
