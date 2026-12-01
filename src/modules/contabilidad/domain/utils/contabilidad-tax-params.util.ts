import {
  CONTABILIDAD_IGV_RATE_KIND,
  CONTABILIDAD_IGV_RATE_MODE,
  CONTABILIDAD_TAX_REGIME,
  type ContabilidadIgvRateRow,
  type ContabilidadRegimeParameterRow,
  type ContabilidadTaxParameterTables,
} from '../constants/contabilidad-tax-parameters.defaults';
import { roundPenAmount } from './contabilidad-journal-amounts';

/** Configuración de la empresa que afecta los parámetros a una fecha. */
export interface ContabilidadTaxParamsOptions {
  /** LEGAL (por defecto), REDUCED_MYPE o CUSTOM. */
  igvRateMode?: string | null;
  /** Solo para CUSTOM: tasa total configurada; 0 se respeta (no se sustituye por 18). */
  customIgvPercent?: number | null;
  taxRegime?: string | null;
}

export interface ContabilidadIgvRateSnapshot {
  rateKind: string;
  validFrom: string | null;
  igvPercent: number;
  ipmPercent: number;
  /** IGV + IPM (lo que se informa como tributo 1000 en el CPE). */
  totalPercent: number;
  isCustom: boolean;
}

export interface ContabilidadTaxParamsSnapshot {
  /** AAAA-MM-DD consultado. */
  date: string;
  year: number;
  uit: number;
  uitYear: number;
  /** true si la UIT del año aún no está registrada y se usa la última conocida. */
  uitIsProvisional: boolean;
  igv: ContabilidadIgvRateSnapshot;
  /** Tasa general vigente (para comparar/reportar aunque la empresa use otra). */
  standardIgv: ContabilidadIgvRateSnapshot;
  regime: ContabilidadRegimeParameterRow;
}

function toIsoDate(date: string | Date): string {
  if (date instanceof Date) {
    const y = date.getUTCFullYear();
    const m = String(date.getUTCMonth() + 1).padStart(2, '0');
    const d = String(date.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  const iso = date.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    throw new Error(`Fecha no válida para parámetros tributarios: ${date}`);
  }
  return iso;
}

function pickIgvRow(
  rows: ContabilidadIgvRateRow[],
  rateKind: string,
  iso: string,
): ContabilidadIgvRateRow | null {
  const candidates = rows
    .filter((r) => r.rateKind === rateKind && r.validFrom <= iso)
    .sort((a, b) => b.validFrom.localeCompare(a.validFrom));
  return candidates[0] ?? null;
}

function toSnapshot(
  row: ContabilidadIgvRateRow,
  isCustom = false,
): ContabilidadIgvRateSnapshot {
  return {
    rateKind: row.rateKind,
    validFrom: row.validFrom,
    igvPercent: row.igvPercent,
    ipmPercent: row.ipmPercent,
    totalPercent: roundPenAmount(row.igvPercent + row.ipmPercent),
    isCustom,
  };
}

export function resolveRegimeParameters(
  tables: ContabilidadTaxParameterTables,
  regime: string | null | undefined,
  date: string | Date,
): ContabilidadRegimeParameterRow {
  const iso = toIsoDate(date);
  const code = normalizeTaxRegime(regime);
  const row = tables.regimes
    .filter((r) => r.regime === code && r.validFrom <= iso)
    .sort((a, b) => b.validFrom.localeCompare(a.validFrom))[0];
  if (!row) {
    throw new Error(`No hay parámetros de renta para el régimen ${code}.`);
  }
  return row;
}

/** Normaliza códigos heredados (MYPE → RMT, NRUS → RER). */
export function normalizeTaxRegime(regime: string | null | undefined): string {
  const code = (regime ?? '').trim().toUpperCase();
  if (code === 'MYPE') return CONTABILIDAD_TAX_REGIME.RMT;
  if (code === 'NRUS') return CONTABILIDAD_TAX_REGIME.RER;
  if (
    code === CONTABILIDAD_TAX_REGIME.RMT ||
    code === CONTABILIDAD_TAX_REGIME.RER
  )
    return code;
  return CONTABILIDAD_TAX_REGIME.GENERAL;
}

export function resolveUitForYear(
  tables: ContabilidadTaxParameterTables,
  year: number,
): { uit: number; uitYear: number; provisional: boolean } {
  const exact = tables.uit.find((u) => u.year === year);
  if (exact) return { uit: exact.amount, uitYear: year, provisional: false };
  const previous = tables.uit
    .filter((u) => u.year < year)
    .sort((a, b) => b.year - a.year)[0];
  const fallback =
    previous ?? [...tables.uit].sort((a, b) => a.year - b.year)[0];
  if (!fallback) throw new Error('No hay valores de UIT registrados.');
  return { uit: fallback.amount, uitYear: fallback.year, provisional: true };
}

/**
 * Parámetros tributarios vigentes a una fecha: UIT del año, tasas IGV/IPM y
 * régimen. Reemplaza a los valores fijos (18, 29.5) del código anterior.
 */
export function taxParamsAt(
  tables: ContabilidadTaxParameterTables,
  date: string | Date,
  options: ContabilidadTaxParamsOptions = {},
): ContabilidadTaxParamsSnapshot {
  const iso = toIsoDate(date);
  const year = Number(iso.slice(0, 4));
  const { uit, uitYear, provisional } = resolveUitForYear(tables, year);

  const standardRow = pickIgvRow(
    tables.igvRates,
    CONTABILIDAD_IGV_RATE_KIND.STANDARD,
    iso,
  );
  if (!standardRow) {
    throw new Error(`No hay tasa de IGV vigente al ${iso}.`);
  }
  const standardIgv = toSnapshot(standardRow);

  const mode = (options.igvRateMode ?? CONTABILIDAD_IGV_RATE_MODE.LEGAL)
    .trim()
    .toUpperCase();
  let igv = standardIgv;
  if (mode === CONTABILIDAD_IGV_RATE_MODE.REDUCED_MYPE) {
    const reduced = pickIgvRow(
      tables.igvRates,
      CONTABILIDAD_IGV_RATE_KIND.REDUCED_MYPE,
      iso,
    );
    if (reduced) igv = toSnapshot(reduced);
  } else if (mode === CONTABILIDAD_IGV_RATE_MODE.CUSTOM) {
    const total = Number(options.customIgvPercent);
    if (!Number.isFinite(total) || total < 0) {
      throw new Error('La tasa de IGV personalizada no es válida.');
    }
    // IPM: se mantiene la proporción legal mientras la tasa lo permita; 0% → 0 y 0.
    const ipm = Math.min(standardIgv.ipmPercent, total);
    igv = {
      rateKind: 'CUSTOM',
      validFrom: null,
      igvPercent: roundPenAmount(total - ipm),
      ipmPercent: ipm,
      totalPercent: roundPenAmount(total),
      isCustom: true,
    };
  }

  return {
    date: iso,
    year,
    uit,
    uitYear,
    uitIsProvisional: provisional,
    igv,
    standardIgv,
    regime: resolveRegimeParameters(tables, options.taxRegime, iso),
  };
}

export interface ContabilidadIgvAmounts {
  /** Base imponible. */
  base: number;
  /** IGV + IPM (importe del tributo 1000). */
  tax: number;
  /** Parte IGV (cuenta 40111). */
  igvPart: number;
  /** Parte IPM (cuenta 40112). */
  ipmPart: number;
  total: number;
}

/** Calcula el impuesto de una base con la tasa vigente; redondeo al final. */
export function computeIgvFromBase(
  base: number,
  rate: Pick<ContabilidadIgvRateSnapshot, 'igvPercent' | 'ipmPercent'>,
): ContabilidadIgvAmounts {
  const totalPercent = rate.igvPercent + rate.ipmPercent;
  const tax = roundPenAmount((base * totalPercent) / 100);
  const split = splitIgvIpm(tax, rate);
  return {
    base: roundPenAmount(base),
    tax,
    igvPart: split.igv,
    ipmPart: split.ipm,
    total: roundPenAmount(base + tax),
  };
}

/** Separa un importe de impuesto total en su parte IGV y parte IPM (para reportes/asientos). */
export function splitIgvIpm(
  taxAmount: number,
  rate: Pick<ContabilidadIgvRateSnapshot, 'igvPercent' | 'ipmPercent'>,
): { igv: number; ipm: number } {
  const totalPercent = rate.igvPercent + rate.ipmPercent;
  if (totalPercent <= 0) return { igv: 0, ipm: 0 };
  const ipm = roundPenAmount((taxAmount * rate.ipmPercent) / totalPercent);
  return { igv: roundPenAmount(taxAmount - ipm), ipm };
}

/** Último día (AAAA-MM-DD) de un periodo mensual: fecha de referencia del periodo. */
export function periodReferenceDate(year: number, month: number): string {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${String(month).padStart(2, '0')}-${String(last).padStart(2, '0')}`;
}
