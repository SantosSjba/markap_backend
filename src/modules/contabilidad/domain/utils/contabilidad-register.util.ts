import { roundPenAmount } from './contabilidad-journal-amounts';

/**
 * Registro de Ventas / Compras (vista de consulta): mismas filas que alimentan
 * el PLE 14.1 / 8.1 y el SIRE RVIE / RCE. Las notas de crédito restan (montos
 * negativos) y las de débito suman, cada una con el comprobante que modifica
 * (campos 27–30 del 14.1). Así el total del registro coincide con el débito /
 * crédito fiscal neto de la liquidación de IGV.
 */

export const CONTABILIDAD_REGISTER_DOCUMENT_KIND = {
  INVOICE: 'INVOICE',
  CREDIT_NOTE: 'CREDIT_NOTE',
  DEBIT_NOTE: 'DEBIT_NOTE',
} as const;

export const CONTABILIDAD_REGISTER_ROW_STATUS = {
  ACTIVE: 'ACTIVE',
  CANCELLED: 'CANCELLED',
} as const;

/** Etiquetas por código SUNAT (tabla 10). */
export const CONTABILIDAD_REGISTER_DOC_TYPE_LABELS: Record<string, string> = {
  '01': 'Factura',
  '02': 'Recibo por honorarios',
  '03': 'Boleta de venta',
  '07': 'Nota de crédito',
  '08': 'Nota de débito',
  '00': 'Otro comprobante',
};

export const CONTABILIDAD_REGISTER_STATUS_LABELS: Record<string, string> = {
  ACTIVE: 'Registrado',
  CANCELLED: 'Anulado',
};

export interface RegisterAmountsRow {
  status: string;
  taxableBase: number;
  igv: number;
  total: number;
  /** Compras: IGV sin derecho a crédito fiscal (boleta, RH). */
  noCredit?: boolean;
}

export interface RegisterTotals {
  count: number;
  cancelled: number;
  taxableBase: number;
  igv: number;
  total: number;
  /** Compras: IGV con derecho a crédito fiscal (para cuadrar con la liquidación). */
  igvWithCredit: number;
}

/** Totales del registro: anulados se cuentan aparte; NC ya vienen en negativo. */
export function summarizeRegisterRows(
  rows: readonly RegisterAmountsRow[],
): RegisterTotals {
  const acc: RegisterTotals = {
    count: 0,
    cancelled: 0,
    taxableBase: 0,
    igv: 0,
    total: 0,
    igvWithCredit: 0,
  };
  for (const r of rows) {
    if (r.status === CONTABILIDAD_REGISTER_ROW_STATUS.CANCELLED) {
      acc.cancelled += 1;
      continue;
    }
    acc.count += 1;
    acc.taxableBase += r.taxableBase;
    acc.igv += r.igv;
    acc.total += r.total;
    if (!r.noCredit) acc.igvWithCredit += r.igv;
  }
  return {
    ...acc,
    taxableBase: roundPenAmount(acc.taxableBase),
    igv: roundPenAmount(acc.igv),
    total: roundPenAmount(acc.total),
    igvWithCredit: roundPenAmount(acc.igvWithCredit),
  };
}

/** Importe de una nota con signo: NC resta, ND suma. */
export function signedNoteAmount(amount: number, isCreditNote: boolean) {
  return roundPenAmount((isCreditNote ? -1 : 1) * amount);
}
