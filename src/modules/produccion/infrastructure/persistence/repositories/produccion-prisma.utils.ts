import { Prisma } from '@prisma/client';

export function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

export function numOrNull(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export const dec = (v: number) => new Prisma.Decimal(v);
export const decOrNull = (v: number | null | undefined) =>
  v === null || v === undefined ? null : new Prisma.Decimal(v);

/** `YYYY-MM-DD` → medianoche UTC; ISO completo tal cual. */
export function toDate(v: string | null | undefined): Date | null {
  if (!v) return null;
  return new Date(v.length === 10 ? `${v}T00:00:00.000Z` : v);
}

/** `YYYY-MM-DD` → fin del día UTC (filtros «hasta»). */
export function toEndOfDay(v: string): Date {
  return new Date(
    v.length === 10 ? `${v}T23:59:59.999Z` : new Date(v).toISOString(),
  );
}
