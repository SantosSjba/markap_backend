import { round2 } from '../utils/round';

export interface CurrencyAmount {
  currency: string;
  amount: number;
}

const CURRENCY_ORDER = ['PEN', 'USD', 'EUR'];

function currencyRank(c: string): number {
  const i = CURRENCY_ORDER.indexOf(c);
  return i === -1 ? CURRENCY_ORDER.length : i;
}

/** Ordena PEN, USD, EUR y luego el resto alfabéticamente. */
export function compareCurrency(a: string, b: string): number {
  return currencyRank(a) - currencyRank(b) || a.localeCompare(b);
}

/**
 * Agrupa montos por moneda. Nunca suma monedas distintas; redondea al final.
 */
export function sumByCurrency(
  items: { currency: string; amount: number }[],
): CurrencyAmount[] {
  const acc = new Map<string, number>();
  for (const i of items)
    acc.set(i.currency, (acc.get(i.currency) ?? 0) + i.amount);
  return [...acc.entries()]
    .sort(([a], [b]) => compareCurrency(a, b))
    .map(([currency, amount]) => ({ currency, amount: round2(amount) }));
}

/** Monto de una moneda dentro de una lista agrupada (0 si no está). */
export function amountIn(list: CurrencyAmount[], currency: string): number {
  return list.find((x) => x.currency === currency)?.amount ?? 0;
}
