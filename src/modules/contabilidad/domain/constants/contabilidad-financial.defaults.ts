import {
  CONTABILIDAD_ACCOUNT_TYPE_LABELS as PCGE_ACCOUNT_TYPE_LABELS,
  CONTABILIDAD_ACCOUNT_TYPES,
} from './contabilidad-pcge.defaults';

export const CONTABILIDAD_FINANCIAL_APP_SLUG = 'contabilidad';

/**
 * Saldo de una cuenta según su naturaleza:
 * - deudora (activo, gasto, analítica 9x, orden): debe − haber;
 * - acreedora (pasivo, patrimonio, ingreso, 79, saldos intermediarios 80–89): haber − debe.
 *
 * La cuenta 79 es analítica pero de naturaleza acreedora (contrapartida del
 * destino), por eso se distingue por código.
 */
export function accountBalanceFromTotals(
  accountType: string,
  totalDebit: number,
  totalCredit: number,
  accountCode?: string | null,
): number {
  const d = totalDebit;
  const c = totalCredit;
  switch (accountType) {
    case CONTABILIDAD_ACCOUNT_TYPES.ASSET:
    case CONTABILIDAD_ACCOUNT_TYPES.EXPENSE:
    case CONTABILIDAD_ACCOUNT_TYPES.MEMO:
      return d - c;
    case CONTABILIDAD_ACCOUNT_TYPES.ANALYTICAL:
      return accountCode?.startsWith('79') ? c - d : d - c;
    default:
      // LIABILITY, EQUITY, INCOME, RESULT
      return c - d;
  }
}

/** Etiquetas de tipo de cuenta (única fuente: el catálogo PCGE). */
export const CONTABILIDAD_ACCOUNT_TYPE_LABELS: Record<string, string> =
  PCGE_ACCOUNT_TYPE_LABELS;
