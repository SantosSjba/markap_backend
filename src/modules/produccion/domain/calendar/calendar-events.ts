import { round2 } from '../utils/round';

export const CALENDAR_MAX_RANGE_DAYS = 93;
export const CALENDAR_RANGE_MESSAGE = `El rango del calendario no puede superar ${CALENDAR_MAX_RANGE_DAYS} días`;
/** Saldo pendiente mínimo (moneda del pedido) para generar el evento de cobro. */
export const CALENDAR_BALANCE_EPSILON = 0.009;

export const CALENDAR_EVENT_TYPES = [
  'MEETING',
  'MEASUREMENT',
  'INSTALLATION',
  'DEADLINE',
  'OTHER',
] as const;
export type ProduccionCalendarEventType = (typeof CALENDAR_EVENT_TYPES)[number];

export type ProduccionCalendarSource =
  | 'MANUAL'
  | 'WO_START'
  | 'WO_END'
  | 'DELIVERY'
  | 'QUOTE_EXPIRY'
  | 'BALANCE_DUE';

export type ProduccionCalendarLinkKind =
  | 'order'
  | 'workOrder'
  | 'quotation'
  | 'delivery';

export interface ProduccionCalendarEventView {
  id: string;
  source: ProduccionCalendarSource;
  title: string;
  /** ISO 8601. */
  date: string;
  allDay: boolean;
  eventType?: ProduccionCalendarEventType;
  link: { kind: ProduccionCalendarLinkKind | null; id: string | null };
  meta: { code?: string; clientName?: string; status?: string };
}

export interface CalendarManualSource {
  id: string;
  eventType: ProduccionCalendarEventType;
  title: string;
  startsAt: string;
  endsAt?: string | null;
  allDay: boolean;
  orderId: string | null;
  workOrderId: string | null;
}

export interface CalendarWorkOrderSource {
  id: string;
  code: string;
  status: string;
  clientName: string | null;
  scheduledStart: string | null;
  scheduledEnd: string | null;
  dueAt: string | null;
}

export interface CalendarDeliverySource {
  id: string;
  code: string;
  status: string;
  scheduledAt: string | null;
  orderCode: string;
  clientName: string;
}

export interface CalendarQuotationSource {
  id: string;
  code: string;
  status: string;
  validUntil: string | null;
  clientName: string;
}

export interface CalendarOrderBalanceSource {
  id: string;
  code: string;
  status: string;
  clientName: string;
  currency: string;
  promisedDeliveryAt: string | null;
  pending: number;
}

export interface CalendarSources {
  manual: CalendarManualSource[];
  workOrders: CalendarWorkOrderSource[];
  deliveries: CalendarDeliverySource[];
  quotations: CalendarQuotationSource[];
  orders: CalendarOrderBalanceSource[];
}

const LIMA_OFFSET_MS = -5 * 60 * 60 * 1000;
const isMidnightUtc = (iso: string) => /T00:00:00(\.000)?Z$/.test(iso);

/**
 * Día calendario de un instante. Los valores a medianoche UTC son fechas sin hora
 * (vigencia, compromiso, inicio/fin planificado) y conservan su día; el resto se
 * ubica por día de Lima (UTC−5).
 */
export function calendarDayOf(iso: string): string {
  if (isMidnightUtc(iso)) return iso.slice(0, 10);
  return new Date(Date.parse(iso) + LIMA_OFFSET_MS).toISOString().slice(0, 10);
}

export function inCalendarRange(iso: string, from: string, to: string) {
  const d = calendarDayOf(iso);
  return d >= from && d <= to;
}

/** Ventana UTC [start, end) que cubre los días Lima `from..to` y las fechas sin hora. */
export function calendarQueryWindow(
  from: string,
  to: string,
): {
  start: string;
  endExclusive: string;
} {
  const next = new Date(Date.parse(`${to}T00:00:00Z`) + 86_400_000)
    .toISOString()
    .slice(0, 10);
  return {
    start: `${from}T00:00:00.000Z`,
    endExclusive: `${next}T05:00:00.000Z`,
  };
}

/** Días (inclusive) entre dos `YYYY-MM-DD`. */
export function calendarRangeDays(from: string, to: string): number {
  const ms = Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`);
  return Math.round(ms / 86_400_000) + 1;
}

/**
 * Arma (sin guardar) los eventos derivados dentro de [from, to] y los mezcla con los manuales.
 * - OT PENDING|IN_PROGRESS: inicio (`scheduledStart`) y fin (`scheduledEnd`, o `dueAt` si no hay).
 * - Entregas SCHEDULED por `scheduledAt`.
 * - Cotizaciones SENT por `validUntil`.
 * - Pedidos READY|DELIVERED con saldo > 0.009, en `promisedDeliveryAt` (hoy si no tiene).
 */
export function buildCalendarEvents(
  src: CalendarSources,
  range: { from: string; to: string; todayIso: string },
): ProduccionCalendarEventView[] {
  const { from, to, todayIso } = range;
  const ok = (iso: string | null): iso is string =>
    !!iso && inCalendarRange(iso, from, to);
  const out: ProduccionCalendarEventView[] = [];

  for (const m of src.manual) {
    // Se solapa con el rango: empieza dentro, o empezó antes y termina dentro/después.
    const startsDay = calendarDayOf(m.startsAt);
    const endsDay = calendarDayOf(m.endsAt ?? m.startsAt);
    if (startsDay > to || endsDay < from) continue;
    const link = m.orderId
      ? { kind: 'order' as const, id: m.orderId }
      : m.workOrderId
        ? { kind: 'workOrder' as const, id: m.workOrderId }
        : { kind: null, id: null };
    out.push({
      id: m.id,
      source: 'MANUAL',
      title: m.title,
      date: m.startsAt,
      allDay: m.allDay,
      eventType: m.eventType,
      link,
      meta: {},
    });
  }

  for (const w of src.workOrders) {
    if (w.status !== 'PENDING' && w.status !== 'IN_PROGRESS') continue;
    const meta = {
      code: w.code,
      status: w.status,
      ...(w.clientName ? { clientName: w.clientName } : {}),
    };
    const link = { kind: 'workOrder' as const, id: w.id };
    if (ok(w.scheduledStart))
      out.push({
        id: `WO_START:${w.id}`,
        source: 'WO_START',
        title: `Inicio de ${w.code}`,
        date: w.scheduledStart,
        allDay: true,
        link,
        meta,
      });
    const end = w.scheduledEnd ?? w.dueAt;
    if (ok(end))
      out.push({
        id: `WO_END:${w.id}`,
        source: 'WO_END',
        title: `Fin de ${w.code}`,
        date: end,
        allDay: true,
        link,
        meta,
      });
  }

  for (const d of src.deliveries) {
    if (d.status !== 'SCHEDULED' || !ok(d.scheduledAt)) continue;
    out.push({
      id: `DELIVERY:${d.id}`,
      source: 'DELIVERY',
      title: `Entrega ${d.code} · ${d.clientName}`,
      date: d.scheduledAt,
      allDay: isMidnightUtc(d.scheduledAt),
      link: { kind: 'delivery', id: d.id },
      meta: { code: d.code, clientName: d.clientName, status: d.status },
    });
  }

  for (const q of src.quotations) {
    if (q.status !== 'SENT' || !ok(q.validUntil)) continue;
    out.push({
      id: `QUOTE_EXPIRY:${q.id}`,
      source: 'QUOTE_EXPIRY',
      title: `Vence cotización ${q.code} · ${q.clientName}`,
      date: q.validUntil,
      allDay: true,
      link: { kind: 'quotation', id: q.id },
      meta: { code: q.code, clientName: q.clientName, status: q.status },
    });
  }

  for (const o of src.orders) {
    if (o.status !== 'READY' && o.status !== 'DELIVERED') continue;
    if (!(o.pending > CALENDAR_BALANCE_EPSILON)) continue;
    const date = o.promisedDeliveryAt ?? `${todayIso}T00:00:00.000Z`;
    if (!ok(date)) continue;
    out.push({
      id: `BALANCE_DUE:${o.id}`,
      source: 'BALANCE_DUE',
      title: `Saldo por cobrar ${o.code} · ${o.currency} ${round2(o.pending).toFixed(2)}`,
      date,
      allDay: true,
      link: { kind: 'order', id: o.id },
      meta: { code: o.code, clientName: o.clientName, status: o.status },
    });
  }

  return out.sort(
    (a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title),
  );
}
