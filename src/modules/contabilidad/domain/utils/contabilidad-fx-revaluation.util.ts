import { roundPenAmount } from './contabilidad-journal-amounts';
import {
  rateFor,
  rateNatureForAccountType,
  rateSideFor,
  type ContabilidadRateSide,
} from './contabilidad-multicurrency.util';

/**
 * Saldo en moneda extranjera de una cuenta monetaria. Los importes son con
 * signo deudor (debe − haber): un pasivo tiene saldo negativo.
 */
export interface FxAccountBalance {
  accountId: string;
  accountCode: string;
  accountType: string;
  currencyCode: string;
  foreignBalance: number;
  bookBalancePen: number;
}

export interface FxRevaluationLine {
  accountId: string;
  accountCode: string;
  accountType: string;
  currencyCode: string;
  foreignBalance: number;
  bookBalancePen: number;
  rateSide: ContabilidadRateSide;
  rate: number;
  revaluedBalancePen: number;
  /** Ajuste con signo deudor: > 0 debita la cuenta (ganancia), < 0 la abona (pérdida). */
  difference: number;
}

export interface FxRevaluationResult {
  lines: FxRevaluationLine[];
  totalGain: number;
  totalLoss: number;
}

/**
 * Actualiza saldos en moneda extranjera al tipo de cambio de cierre: activos a
 * compra y pasivos a venta. La diferencia se reconoce en 776 (ganancia) o 676
 * (pérdida). Lanza un error si falta el tipo de cambio de alguna moneda.
 */
export function computeFxRevaluation(
  balances: readonly FxAccountBalance[],
  ratesByCurrency: ReadonlyMap<string, { buyRate: number; sellRate: number }>,
): FxRevaluationResult {
  const lines: FxRevaluationLine[] = [];
  let totalGain = 0;
  let totalLoss = 0;

  for (const balance of balances) {
    const foreign = roundPenAmount(balance.foreignBalance);
    const book = roundPenAmount(balance.bookBalancePen);
    if (Math.abs(foreign) < 0.005 && Math.abs(book) < 0.005) continue;
    const rates = ratesByCurrency.get(balance.currencyCode);
    if (!rates) {
      throw new Error(
        `No hay tipo de cambio registrado para ${balance.currencyCode} a la fecha de cierre.`,
      );
    }
    const nature = rateNatureForAccountType(balance.accountType);
    const rate = rateFor(nature, rates);
    const revalued = roundPenAmount(foreign * rate);
    const difference = roundPenAmount(revalued - book);
    if (Math.abs(difference) < 0.005) continue;
    if (difference > 0) totalGain += difference;
    else totalLoss += -difference;
    lines.push({
      accountId: balance.accountId,
      accountCode: balance.accountCode,
      accountType: balance.accountType,
      currencyCode: balance.currencyCode,
      foreignBalance: foreign,
      bookBalancePen: book,
      rateSide: rateSideFor(nature),
      rate,
      revaluedBalancePen: revalued,
      difference,
    });
  }

  return {
    lines,
    totalGain: roundPenAmount(totalGain),
    totalLoss: roundPenAmount(totalLoss),
  };
}

export interface FxJournalLine {
  accountId: string;
  debit?: number;
  credit?: number;
  foreignCurrency?: string;
  foreignAmount?: number;
  exchangeRate?: number;
  fxAdjustment?: boolean;
  description: string;
}

/**
 * Líneas del asiento de diferencia de cambio. Las líneas de las cuentas
 * revaluadas conservan la moneda (importe extranjero 0) para que el próximo
 * cierre parta del saldo ya actualizado.
 */
export function buildFxRevaluationJournalLines(
  result: FxRevaluationResult,
  gainAccountId: string,
  lossAccountId: string,
): FxJournalLine[] {
  const lines: FxJournalLine[] = result.lines.map((line) => ({
    accountId: line.accountId,
    ...(line.difference > 0
      ? { debit: line.difference }
      : { credit: -line.difference }),
    foreignCurrency: line.currencyCode,
    foreignAmount: 0,
    exchangeRate: line.rate,
    fxAdjustment: true,
    description: `Diferencia de cambio ${line.currencyCode} ${line.accountCode} (T.C. ${line.rate.toFixed(3)})`,
  }));
  if (result.totalGain >= 0.005) {
    lines.push({
      accountId: gainAccountId,
      credit: result.totalGain,
      description: 'Ganancia por diferencia de cambio',
    });
  }
  if (result.totalLoss >= 0.005) {
    lines.push({
      accountId: lossAccountId,
      debit: result.totalLoss,
      description: 'Pérdida por diferencia de cambio',
    });
  }
  return lines;
}
