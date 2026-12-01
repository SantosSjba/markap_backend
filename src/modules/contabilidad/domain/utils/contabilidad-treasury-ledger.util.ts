import { roundPenAmount } from './contabilidad-journal-amounts';

/**
 * Comparación del saldo de tesorería (auxiliar de movimientos) con el saldo contable
 * (libro mayor de la cuenta asociada). Difieren cuando hay asientos manuales o datos
 * antiguos sobre la cuenta (p. ej. 1011 / 1041) sin movimiento de tesorería.
 */

/** Cuentas contables usadas por más de una caja o cuenta bancaria. */
export function sharedTreasuryAccountIds(
  accountIds: readonly string[],
): Set<string> {
  const seen = new Set<string>();
  const shared = new Set<string>();
  for (const id of accountIds) {
    if (seen.has(id)) shared.add(id);
    seen.add(id);
  }
  return shared;
}

/** Saldo contable (debe − haber) redondeado a 2 decimales. */
export function ledgerBalanceFromSums(
  debit: number | null | undefined,
  credit: number | null | undefined,
): number {
  return roundPenAmount(Number(debit ?? 0) - Number(credit ?? 0));
}

/** Diferencia contable − tesorería (positiva: el libro mayor tiene más). */
export function treasuryLedgerDifference(
  ledgerBalance: number,
  treasuryBalancePen: number,
): number {
  return roundPenAmount(ledgerBalance - treasuryBalancePen);
}
