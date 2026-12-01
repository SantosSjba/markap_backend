import { round2 } from '../utils/round';

export type PurchaseOrderFlowStatus = 'SENT' | 'PARTIAL' | 'RECEIVED';

export function computePurchaseOrderStatus(
  lines: { quantityOrdered: number; quantityReceived: number }[],
): PurchaseOrderFlowStatus {
  if (lines.length === 0) return 'SENT';
  const allReceived = lines.every(
    (l) => l.quantityReceived >= l.quantityOrdered,
  );
  if (allReceived) return 'RECEIVED';
  if (lines.some((l) => l.quantityReceived > 0)) return 'PARTIAL';
  return 'SENT';
}

/** Totales en la moneda de la OC; el redondeo se aplica al final. */
export function computePurchaseOrderTotals(
  lines: { quantityOrdered: number; unitPrice: number }[],
  igvEnabled: boolean,
  igvPercent: number,
): { subtotal: number; igv: number; total: number } {
  const raw = lines.reduce((s, l) => s + l.quantityOrdered * l.unitPrice, 0);
  const igvRaw = igvEnabled ? (raw * igvPercent) / 100 : 0;
  return {
    subtotal: round2(raw),
    igv: round2(igvRaw),
    total: round2(raw + igvRaw),
  };
}

export function resolvePurchaseOrderCurrency(i: {
  currency?: string | null;
  supplierDefaultCurrency?: string | null;
  baseCurrency: string;
  exchangeRate?: number | null;
}): { currency: string; exchangeRate: number | null; missingRate: boolean } {
  const currency = i.currency || i.supplierDefaultCurrency || i.baseCurrency;
  if (currency === i.baseCurrency)
    return { currency, exchangeRate: null, missingRate: false };
  const rate =
    i.exchangeRate != null &&
    Number.isFinite(i.exchangeRate) &&
    i.exchangeRate > 0
      ? i.exchangeRate
      : null;
  return { currency, exchangeRate: rate, missingRate: rate == null };
}
