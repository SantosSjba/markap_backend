import type {
  CalendarDeliverySource,
  CalendarQuotationSource,
  CalendarWorkOrderSource,
  ProduccionCalendarEventType,
} from '../calendar/calendar-events';

export const PRODUCCION_CALENDAR_REPOSITORY = Symbol(
  'ProduccionCalendarRepository',
);

export interface ProduccionCalendarEventRecord {
  id: string;
  applicationId: string;
  eventType: ProduccionCalendarEventType;
  title: string;
  description: string | null;
  location: string | null;
  startsAt: string;
  endsAt: string | null;
  allDay: boolean;
  orderId: string | null;
  workOrderId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProduccionCalendarEventWrite {
  eventType: ProduccionCalendarEventType;
  title: string;
  description: string | null;
  location: string | null;
  startsAt: string;
  endsAt: string | null;
  allDay: boolean;
  orderId: string | null;
  workOrderId: string | null;
}

/** Pedido listo/entregado con lo necesario para calcular el saldo pendiente. */
export interface ProduccionCalendarOrderRow {
  id: string;
  code: string;
  status: string;
  clientName: string;
  currency: string;
  promisedDeliveryAt: string | null;
  discountAmount: number;
  igvEnabled: boolean;
  igvPercent: number;
  depositPercent: number;
  lines: {
    quantity: number;
    unitPrice: number;
    discountPercent: number | null;
  }[];
  payments: {
    kind: 'DEPOSIT' | 'PARTIAL' | 'BALANCE' | 'REFUND';
    amount: number;
    status: 'PAID' | 'VOID';
  }[];
}

export interface ProduccionCalendarDerivedRows {
  workOrders: CalendarWorkOrderSource[];
  deliveries: CalendarDeliverySource[];
  quotations: CalendarQuotationSource[];
  orders: ProduccionCalendarOrderRow[];
}

export interface ProduccionCalendarRepository {
  listManual(
    applicationId: string,
    range: { from: string; to: string },
  ): Promise<ProduccionCalendarEventRecord[]>;
  /**
   * Fuentes de los eventos derivados con ≤ 4 consultas (una por origen), ya acotadas al rango.
   * `includeUndatedOrders`: incluir pedidos sin fecha prometida (se fechan «hoy»).
   */
  findDerived(
    applicationId: string,
    range: { from: string; to: string },
    includeUndatedOrders: boolean,
  ): Promise<ProduccionCalendarDerivedRows>;
  findManual(id: string): Promise<ProduccionCalendarEventRecord | null>;
  createManual(
    applicationId: string,
    data: ProduccionCalendarEventWrite,
  ): Promise<string>;
  updateManual(
    id: string,
    patch: Partial<ProduccionCalendarEventWrite>,
  ): Promise<void>;
  deleteManual(id: string): Promise<void>;
  /** ¿El pedido / la OT pertenece a la aplicación? */
  orderExists(applicationId: string, id: string): Promise<boolean>;
  workOrderExists(applicationId: string, id: string): Promise<boolean>;
}
