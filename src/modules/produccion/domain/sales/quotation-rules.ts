import { round2 } from '../utils/round';

export const QUOTATION_NOT_DRAFT_MESSAGE =
  'Solo se puede editar una cotización en borrador; crea una nueva versión';
export const QUOTATION_VERSION_CONFLICT_MESSAGE =
  'Ya existe una versión en curso; recarga';

/** America/Lima no tiene horario de verano: UTC-5 fijo. */
const LIMA_OFFSET_MS = -5 * 60 * 60 * 1000;

/** Fecha de hoy en Lima como `YYYY-MM-DD`. */
export function limaTodayIso(now: Date = new Date()): string {
  return new Date(now.getTime() + LIMA_OFFSET_MS).toISOString().slice(0, 10);
}

/** Suma días calendario a una fecha `YYYY-MM-DD`. */
export function addDaysToIsoDate(isoDate: string, days: number): string {
  const d = new Date(`${isoDate.slice(0, 10)}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Fecha guardada (medianoche UTC para fechas sin hora) → `YYYY-MM-DD`. */
export function isoDatePart(
  value: string | Date | null | undefined,
): string | null {
  if (!value) return null;
  const iso = typeof value === 'string' ? value : value.toISOString();
  return iso.slice(0, 10);
}

/** `EXPIRED` es virtual: estado SENT y vigencia anterior a hoy (Lima). En BD sigue SENT. */
export function isQuotationExpired(
  status: string,
  validUntil: string | Date | null,
  now: Date = new Date(),
): boolean {
  if (status !== 'SENT') return false;
  const d = isoDatePart(validUntil);
  return d !== null && d < limaTodayIso(now);
}

export function quotationViewStatus<S extends string>(
  status: S,
  validUntil: string | Date | null,
  now: Date = new Date(),
): S | 'EXPIRED' {
  return isQuotationExpired(status, validUntil, now) ? 'EXPIRED' : status;
}

/** Código sin sufijo de versión (`-Vn`). */
export function quotationBaseCode(code: string): string {
  return code.replace(/-V\d+$/i, '');
}

function fmtCm(n: number | null): string {
  if (n === null || n === undefined) return '—';
  return String(Math.round(n * 100) / 100);
}

/** «ancho×profundidad×alto cm»; null si no hay ninguna medida. */
export function formatDimensionsText(
  widthCm: number | null,
  depthCm: number | null,
  heightCm: number | null,
): string | null {
  if (widthCm == null && depthCm == null && heightCm == null) return null;
  return `${fmtCm(widthCm)}×${fmtCm(depthCm)}×${fmtCm(heightCm)} cm`;
}

export function salesLineSubtotal(l: {
  quantity: number;
  unitPrice: number;
  discountPercent?: number | null;
}): number {
  return round2(
    l.quantity * l.unitPrice * (1 - (l.discountPercent ?? 0) / 100),
  );
}
