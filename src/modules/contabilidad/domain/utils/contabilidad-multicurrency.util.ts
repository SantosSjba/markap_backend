import { roundPenAmount } from './contabilidad-journal-amounts';

export const FUNCTIONAL_CURRENCY = 'PEN';

/** La SBS publica el tipo de cambio con 3 decimales. */
export const EXCHANGE_RATE_DECIMALS = 3;

export function normalizeCurrencyCode(code?: string | null): string {
  const normalized = code?.trim().toUpperCase();
  return normalized && normalized.length === 3
    ? normalized
    : FUNCTIONAL_CURRENCY;
}

/** Redondea un tipo de cambio a 3 decimales. */
export function roundExchangeRate(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/** Interpreta un tipo de cambio (> 0) redondeado a 3 decimales; NaN si no es válido. */
export function parseExchangeRate(
  value: number | string | null | undefined,
): number {
  if (value === null || value === undefined || value === '') return NaN;
  const n =
    typeof value === 'number' ? value : Number(String(value).replace(',', '.'));
  if (!Number.isFinite(n) || n <= 0) return NaN;
  const rounded = roundExchangeRate(n);
  return rounded > 0 ? rounded : NaN;
}

export function convertForeignToPen(
  foreignAmount: number,
  exchangeRate: number,
): number {
  return roundPenAmount(foreignAmount * exchangeRate);
}

export function formatExchangeRate(value: number): string {
  const rate = parseExchangeRate(value);
  return Number.isFinite(rate) ? rate.toFixed(EXCHANGE_RATE_DECIMALS) : '';
}

export function assertPenAmountMatchesForeign(
  penAmount: number,
  foreignAmount: number,
  exchangeRate: number,
): void {
  const expected = convertForeignToPen(foreignAmount, exchangeRate);
  if (Math.abs(penAmount - expected) > 0.02) {
    throw new Error(
      'El importe en soles no coincide con moneda extranjera × tipo de cambio',
    );
  }
}

/**
 * Valida un par compra/venta: ambos > 0, compra ≤ venta. Devuelve los valores
 * redondeados a 3 decimales o lanza un error con mensaje para el usuario.
 */
export function normalizeExchangeRatePair(
  buy: number | string | null | undefined,
  sell: number | string | null | undefined,
): { buyRate: number; sellRate: number } {
  const buyRate = parseExchangeRate(buy);
  const sellRate = parseExchangeRate(sell);
  if (!Number.isFinite(buyRate))
    throw new Error('El tipo de cambio compra debe ser mayor que cero.');
  if (!Number.isFinite(sellRate))
    throw new Error('El tipo de cambio venta debe ser mayor que cero.');
  if (buyRate > sellRate)
    throw new Error(
      'El tipo de cambio compra no puede ser mayor que el de venta.',
    );
  return { buyRate, sellRate };
}

/**
 * Naturaleza de la operación para elegir el tipo de cambio (SBS):
 * activos, ventas y cobranzas → compra; pasivos, compras, pagos e IGV → venta.
 */
export const CONTABILIDAD_RATE_NATURE = {
  ASSET: 'ASSET',
  SALE: 'SALE',
  COLLECTION: 'COLLECTION',
  LIABILITY: 'LIABILITY',
  PURCHASE: 'PURCHASE',
  PAYMENT: 'PAYMENT',
  TAX: 'TAX',
} as const;

export type ContabilidadRateNature =
  (typeof CONTABILIDAD_RATE_NATURE)[keyof typeof CONTABILIDAD_RATE_NATURE];

export type ContabilidadRateSide = 'BUY' | 'SELL';

const BUY_NATURES = new Set<ContabilidadRateNature>([
  CONTABILIDAD_RATE_NATURE.ASSET,
  CONTABILIDAD_RATE_NATURE.SALE,
  CONTABILIDAD_RATE_NATURE.COLLECTION,
]);

export function rateSideFor(
  nature: ContabilidadRateNature,
): ContabilidadRateSide {
  return BUY_NATURES.has(nature) ? 'BUY' : 'SELL';
}

/** Tipo de cambio aplicable según la naturaleza (compra o venta). */
export function rateFor(
  nature: ContabilidadRateNature,
  rate: { buyRate: number; sellRate: number },
): number {
  return rateSideFor(nature) === 'BUY' ? rate.buyRate : rate.sellRate;
}

/**
 * Naturaleza por tipo de cuenta: activo/ingreso → compra; pasivo/gasto → venta.
 * Las demás (patrimonio, analíticas) usan venta.
 */
export function rateNatureForAccountType(
  accountType: string,
): ContabilidadRateNature {
  switch (accountType) {
    case 'ASSET':
      return CONTABILIDAD_RATE_NATURE.ASSET;
    case 'INCOME':
      return CONTABILIDAD_RATE_NATURE.SALE;
    case 'EXPENSE':
      return CONTABILIDAD_RATE_NATURE.PURCHASE;
    default:
      return CONTABILIDAD_RATE_NATURE.LIABILITY;
  }
}

export interface PublishedExchangeRate {
  rateDate: string;
  buyRate: number;
  sellRate: number;
}

/**
 * Elige el tipo de cambio publicado para una fecha: el del mismo día o, si no
 * hubo publicación, el último anterior. Null si no hay ninguno previo.
 */
export function pickPublishedRate(
  rates: readonly PublishedExchangeRate[],
  date: string,
): PublishedExchangeRate | null {
  let best: PublishedExchangeRate | null = null;
  for (const rate of rates) {
    if (rate.rateDate > date) continue;
    if (!best || rate.rateDate > best.rateDate) best = rate;
  }
  return best;
}
