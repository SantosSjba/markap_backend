import { sumByCurrency, type CurrencyAmount } from './currency-totals';
import { daysBetween } from './report-period';

export type AgingBucketKey = '0-30' | '31-60' | '61-90' | '90+';

export const AGING_BUCKETS: { key: AgingBucketKey; label: string }[] = [
  { key: '0-30', label: '0–30 días' },
  { key: '31-60', label: '31–60 días' },
  { key: '61-90', label: '61–90 días' },
  { key: '90+', label: 'Más de 90 días' },
];

export function agingBucketOf(days: number): AgingBucketKey {
  if (days <= 30) return '0-30';
  if (days <= 60) return '31-60';
  if (days <= 90) return '61-90';
  return '90+';
}

/** Días de antigüedad: hoy − día de referencia (0 si la referencia es futura). */
export function agingDays(referenceDay: string, todayIso: string): number {
  return Math.max(0, daysBetween(referenceDay, todayIso));
}

export interface AgingBucket {
  key: AgingBucketKey;
  label: string;
  count: number;
  byCurrency: CurrencyAmount[];
}

/**
 * Cubetas de antigüedad del saldo pendiente. El día de referencia lo decide el llamador
 * (fecha compromiso del pedido o, si no tiene, fecha del pedido).
 */
export function buildAgingBuckets(
  items: { currency: string; pending: number; referenceDay: string }[],
  todayIso: string,
): AgingBucket[] {
  const groups = new Map<
    AgingBucketKey,
    { currency: string; amount: number }[]
  >(AGING_BUCKETS.map((b) => [b.key, []]));
  for (const i of items)
    groups
      .get(agingBucketOf(agingDays(i.referenceDay, todayIso)))!
      .push({ currency: i.currency, amount: i.pending });
  return AGING_BUCKETS.map((b) => ({
    key: b.key,
    label: b.label,
    count: groups.get(b.key)!.length,
    byCurrency: sumByCurrency(groups.get(b.key)!),
  }));
}
