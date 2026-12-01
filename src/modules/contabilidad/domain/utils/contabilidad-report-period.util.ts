import type {
  FinancialReportCompare,
  FinancialReportScope,
} from '../constants/contabilidad-financial-statements.defaults';
import {
  contabilidadPeriodLabel,
  contabilidadPeriodLastDay,
  CONTABILIDAD_MONTH_LABELS,
} from '../constants/contabilidad-period.defaults';

/** Ventana de fechas (AAAA-MM-DD, ambos inclusive) de un reporte. */
export interface ReportWindow {
  dateFrom: string;
  dateTo: string;
  label: string;
}

const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseYmd(value: string): { y: number; m: number; d: number } {
  const match = YMD.exec(value.trim());
  if (!match) throw new Error(`La fecha «${value}» no es válida (AAAA-MM-DD).`);
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const probe = new Date(Date.UTC(y, m - 1, d));
  if (
    probe.getUTCFullYear() !== y ||
    probe.getUTCMonth() !== m - 1 ||
    probe.getUTCDate() !== d
  ) {
    throw new Error(`La fecha «${value}» no es válida (AAAA-MM-DD).`);
  }
  return { y, m, d };
}

function toYmd(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

export function addDays(value: string, days: number): string {
  const { y, m, d } = parseYmd(value);
  return toYmd(new Date(Date.UTC(y, m - 1, d + days)));
}

/** Día anterior (AAAA-MM-DD). */
export function previousDay(value: string): string {
  return addDays(value, -1);
}

/** Días calendario entre dos fechas, ambos inclusive. */
export function daysInclusive(dateFrom: string, dateTo: string): number {
  const a = parseYmd(dateFrom);
  const b = parseYmd(dateTo);
  const ms =
    Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d) + 86_400_000;
  return Math.round(ms / 86_400_000);
}

function shiftYear(value: string, years: number): string {
  const { y, m, d } = parseYmd(value);
  const lastDay = new Date(Date.UTC(y + years, m, 0)).getUTCDate();
  return `${y + years}-${String(m).padStart(2, '0')}-${String(Math.min(d, lastDay)).padStart(2, '0')}`;
}

function dmy(value: string): string {
  const { y, m, d } = parseYmd(value);
  return `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`;
}

function firstDay(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}-01`;
}

export function periodWindow(year: number, month: number): ReportWindow {
  return {
    dateFrom: firstDay(year, month),
    dateTo: contabilidadPeriodLastDay(year, month),
    label: contabilidadPeriodLabel(year, month),
  };
}

export function ytdWindow(year: number, month: number): ReportWindow {
  return {
    dateFrom: firstDay(year, 1),
    dateTo: contabilidadPeriodLastDay(year, month),
    label:
      month === 1
        ? contabilidadPeriodLabel(year, 1)
        : `${CONTABILIDAD_MONTH_LABELS[1]} – ${CONTABILIDAD_MONTH_LABELS[month]} ${year}`,
  };
}

export function rangeWindow(dateFrom: string, dateTo: string): ReportWindow {
  parseYmd(dateFrom);
  parseYmd(dateTo);
  if (dateFrom > dateTo) {
    throw new Error(
      'La fecha inicial no puede ser posterior a la fecha final.',
    );
  }
  return { dateFrom, dateTo, label: `${dmy(dateFrom)} – ${dmy(dateTo)}` };
}

export interface ResolveReportWindowsInput {
  scope: FinancialReportScope;
  compare: FinancialReportCompare;
  /** Periodo ancla (PERIOD y YTD). */
  year?: number | null;
  month?: number | null;
  /** Rango (RANGE). */
  dateFrom?: string | null;
  dateTo?: string | null;
}

/**
 * Ventana del reporte y su comparativo:
 * - PERIOD: el mes; anterior = mes previo; año anterior = mismo mes.
 * - YTD: enero → mes; anterior = enero → mes previo (en enero, todo el año
 *   anterior); año anterior = enero → mismo mes del año previo.
 * - RANGE: fechas indicadas; anterior = rango de igual duración inmediatamente
 *   previo; año anterior = mismas fechas un año antes.
 */
export function resolveReportWindows(input: ResolveReportWindowsInput): {
  current: ReportWindow;
  prior: ReportWindow | null;
} {
  if (input.scope === 'RANGE') {
    if (!input.dateFrom || !input.dateTo) {
      throw new Error('Indique la fecha inicial y la fecha final del rango.');
    }
    const current = rangeWindow(input.dateFrom, input.dateTo);
    if (input.compare === 'NONE') return { current, prior: null };
    if (input.compare === 'PRIOR_YEAR') {
      return {
        current,
        prior: rangeWindow(
          shiftYear(current.dateFrom, -1),
          shiftYear(current.dateTo, -1),
        ),
      };
    }
    const length = daysInclusive(current.dateFrom, current.dateTo);
    const priorTo = previousDay(current.dateFrom);
    return {
      current,
      prior: rangeWindow(addDays(priorTo, -(length - 1)), priorTo),
    };
  }

  const year = input.year ?? 0;
  const month = input.month ?? 0;
  if (!year || month < 1 || month > 12) {
    throw new Error('Seleccione un periodo contable.');
  }
  const build = input.scope === 'YTD' ? ytdWindow : periodWindow;
  const current = build(year, month);
  if (input.compare === 'NONE') return { current, prior: null };
  if (input.compare === 'PRIOR_YEAR') {
    return { current, prior: build(year - 1, month) };
  }
  if (input.scope === 'YTD' && month === 1) {
    return { current, prior: ytdWindow(year - 1, 12) };
  }
  const prevYear = month === 1 ? year - 1 : year;
  const prevMonth = month === 1 ? 12 : month - 1;
  return { current, prior: build(prevYear, prevMonth) };
}

export function parseReportScope(value?: string | null): FinancialReportScope {
  const v = value?.trim().toUpperCase();
  if (!v) return 'PERIOD';
  if (v === 'PERIOD' || v === 'YTD' || v === 'RANGE') return v;
  throw new Error('scope debe ser PERIOD, YTD o RANGE.');
}

export function parseReportCompare(
  value?: string | null,
  legacyComparePrior?: string | null,
): FinancialReportCompare {
  const v = value?.trim().toUpperCase();
  if (!v) return legacyComparePrior === 'false' ? 'NONE' : 'PRIOR_PERIOD';
  if (v === 'PRIOR_PERIOD' || v === 'PRIOR_YEAR' || v === 'NONE') return v;
  throw new Error('compare debe ser PRIOR_PERIOD, PRIOR_YEAR o NONE.');
}
