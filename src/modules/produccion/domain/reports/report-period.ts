import { addDaysToIsoDate, limaTodayIso } from '../sales/quotation-rules';

export interface ReportPeriod {
  /** Día Lima inicial `YYYY-MM-DD` (inclusive). */
  from: string;
  /** Día Lima final `YYYY-MM-DD` (inclusive). */
  to: string;
}

const ISO_DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isIsoDay(v: string): boolean {
  const m = ISO_DAY_RE.exec(v);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return (
    d.getUTCFullYear() === +m[1] &&
    d.getUTCMonth() === +m[2] - 1 &&
    d.getUTCDate() === +m[3]
  );
}

/**
 * Día Lima de un valor guardado. Las fechas sin hora se guardan a medianoche UTC
 * (`T00:00:00.000Z`) y conservan su día; los instantes reales se pasan a Lima (UTC−5).
 */
export function limaDayOf(
  value: string | Date | null | undefined,
): string | null {
  if (!value) return null;
  const iso = typeof value === 'string' ? value : value.toISOString();
  if (iso.length === 10) return iso;
  if (/T00:00:00(\.000)?Z$/.test(iso)) return iso.slice(0, 10);
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return limaTodayIso(d);
}

export function limaMonthOf(value: string | Date | null | undefined) {
  return limaDayOf(value)?.slice(0, 7) ?? null;
}

export function inPeriod(day: string | null, p: ReportPeriod): boolean {
  return day !== null && day >= p.from && day <= p.to;
}

/** Días calendario entre dos días ISO (b − a). */
export function daysBetween(a: string, b: string): number {
  return Math.round(
    (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000,
  );
}

/** Meses `YYYY-MM` entre dos días, inclusive. */
export function monthKeysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let y = +from.slice(0, 4);
  let m = +from.slice(5, 7);
  const endY = +to.slice(0, 4);
  const endM = +to.slice(5, 7);
  while (y < endY || (y === endY && m <= endM)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
    if (out.length > 240) break;
  }
  return out;
}

/** Primer día del mes `n` meses antes del mes de `isoDay`. */
export function monthStartMinus(isoDay: string, n: number): string {
  const y = +isoDay.slice(0, 4);
  const m = +isoDay.slice(5, 7) - 1 - n;
  const d = new Date(Date.UTC(y, m, 1));
  return d.toISOString().slice(0, 10);
}

/** Últimos 12 meses (incluye el mes en curso) hasta hoy. */
export function defaultReportPeriod(todayIso: string): ReportPeriod {
  return { from: monthStartMinus(todayIso, 11), to: todayIso };
}

/** Mes en curso (Lima) hasta hoy. */
export function currentMonthPeriod(todayIso: string): ReportPeriod {
  return { from: `${todayIso.slice(0, 7)}-01`, to: todayIso };
}

/** Semana Lima (lunes a domingo) que contiene `todayIso`. */
export function limaWeekRange(todayIso: string): ReportPeriod {
  const dow = new Date(`${todayIso}T12:00:00Z`).getUTCDay();
  const offset = (dow + 6) % 7;
  const from = addDaysToIsoDate(todayIso, -offset);
  return { from, to: addDaysToIsoDate(from, 6) };
}
