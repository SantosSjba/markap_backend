import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  APPLICATION_REPOSITORY,
  type ApplicationRepository,
} from '../../../../identity/domain/repositories/application.repository';
import {
  buildCalendarEvents,
  calendarDayOf,
  CALENDAR_EVENT_TYPES,
  CALENDAR_MAX_RANGE_DAYS,
  CALENDAR_RANGE_MESSAGE,
  calendarRangeDays,
  type ProduccionCalendarEventType,
  type ProduccionCalendarEventView,
} from '../../../domain/calendar/calendar-events';
import { computeDocumentTotals } from '../../../domain/costing/document-totals.calculator';
import { computeOrderBalance } from '../../../domain/costing/order-balance.calculator';
import {
  PRODUCCION_CALENDAR_REPOSITORY,
  type ProduccionCalendarEventRecord,
  type ProduccionCalendarEventWrite,
  type ProduccionCalendarRepository,
} from '../../../domain/repositories/produccion-calendar.repository';
import { limaTodayIso } from '../../../domain/sales/quotation-rules';
import {
  assertProduccion,
  SLUG,
} from '../produccion-sales/produccion-sales-codes';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const text = (v: string | null | undefined) => v?.trim() || null;

async function appIdOf(
  applications: ApplicationRepository,
  slug: string,
): Promise<string> {
  assertProduccion(slug);
  const app = await applications.findBySlug(SLUG);
  if (!app?.id)
    throw new BadRequestException('Aplicación produccion no encontrada');
  return app.id;
}

/** `from`/`to` obligatorios (`YYYY-MM-DD`), from ≤ to y rango ≤ 93 días. */
export function parseCalendarRange(
  from: string | undefined,
  to: string | undefined,
): { from: string; to: string } {
  const f = from?.trim().slice(0, 10) ?? '';
  const t = to?.trim().slice(0, 10) ?? '';
  if (!DATE_RE.test(f) || !DATE_RE.test(t))
    throw new BadRequestException('Indica from y to con formato YYYY-MM-DD');
  if (Number.isNaN(Date.parse(f)) || Number.isNaN(Date.parse(t)))
    throw new BadRequestException('Fechas inválidas');
  if (t < f)
    throw new BadRequestException(
      'La fecha «to» no puede ser anterior a «from»',
    );
  if (calendarRangeDays(f, t) > CALENDAR_MAX_RANGE_DAYS)
    throw new BadRequestException(CALENDAR_RANGE_MESSAGE);
  return { from: f, to: t };
}

const rangeBounds = (r: { from: string; to: string }) => ({
  from: r.from,
  to: r.to,
});

@Injectable()
export class GetProduccionCalendarUseCase {
  constructor(
    @Inject(PRODUCCION_CALENDAR_REPOSITORY)
    private readonly repo: ProduccionCalendarRepository,
    @Inject(APPLICATION_REPOSITORY)
    private readonly applications: ApplicationRepository,
  ) {}

  async execute(
    applicationSlug: string,
    query: { from?: string; to?: string },
  ): Promise<{ events: ProduccionCalendarEventView[] }> {
    const range = parseCalendarRange(query.from, query.to);
    const applicationId = await appIdOf(this.applications, applicationSlug);
    const todayIso = limaTodayIso();
    const todayInRange = todayIso >= range.from && todayIso <= range.to;
    const [manual, derived] = await Promise.all([
      this.repo.listManual(applicationId, rangeBounds(range)),
      this.repo.findDerived(applicationId, rangeBounds(range), todayInRange),
    ]);
    const orders = derived.orders.map((o) => {
      const totals = computeDocumentTotals({
        lines: o.lines,
        discountAmount: o.discountAmount,
        igvEnabled: o.igvEnabled,
        igvPercent: o.igvPercent,
        depositPercent: o.depositPercent,
      });
      return {
        id: o.id,
        code: o.code,
        status: o.status,
        clientName: o.clientName,
        currency: o.currency,
        promisedDeliveryAt: o.promisedDeliveryAt,
        pending: computeOrderBalance(totals.total, o.payments).pending,
      };
    });
    const events = buildCalendarEvents(
      {
        manual,
        workOrders: derived.workOrders,
        deliveries: derived.deliveries,
        quotations: derived.quotations,
        orders,
      },
      { ...range, todayIso },
    );
    return { events };
  }
}

export interface ProduccionCalendarEventCommand {
  eventType?: string;
  title?: string;
  description?: string | null;
  location?: string | null;
  startsAt?: string;
  endsAt?: string | null;
  allDay?: boolean;
  orderId?: string | null;
  workOrderId?: string | null;
}

function toIso(label: string, v: string): string {
  const ms = Date.parse(v);
  if (Number.isNaN(ms))
    throw new BadRequestException(`La fecha «${label}» no es válida`);
  return new Date(ms).toISOString();
}

@Injectable()
export class ProduccionCalendarEventsUseCases {
  constructor(
    @Inject(PRODUCCION_CALENDAR_REPOSITORY)
    private readonly repo: ProduccionCalendarRepository,
    @Inject(APPLICATION_REPOSITORY)
    private readonly applications: ApplicationRepository,
  ) {}

  async list(
    applicationSlug: string,
    query: { from?: string; to?: string },
  ): Promise<ProduccionCalendarEventRecord[]> {
    const range = parseCalendarRange(query.from, query.to);
    const applicationId = await appIdOf(this.applications, applicationSlug);
    const rows = await this.repo.listManual(applicationId, rangeBounds(range));
    return rows.filter(
      (e) =>
        calendarDayOf(e.startsAt) <= range.to &&
        calendarDayOf(e.endsAt ?? e.startsAt) >= range.from,
    );
  }

  async getById(id: string, applicationSlug: string) {
    const applicationId = await appIdOf(this.applications, applicationSlug);
    return this.getOrFail(id, applicationId);
  }

  async create(applicationSlug: string, c: ProduccionCalendarEventCommand) {
    const applicationId = await appIdOf(this.applications, applicationSlug);
    const title = text(c.title);
    if (!title) throw new BadRequestException('El título es obligatorio');
    if (!c.startsAt)
      throw new BadRequestException('La fecha de inicio es obligatoria');
    const data: ProduccionCalendarEventWrite = {
      eventType: this.eventType(c.eventType ?? 'OTHER'),
      title,
      description: text(c.description),
      location: text(c.location),
      startsAt: toIso('inicio', c.startsAt),
      endsAt: c.endsAt ? toIso('fin', c.endsAt) : null,
      allDay: c.allDay ?? false,
      orderId: text(c.orderId),
      workOrderId: text(c.workOrderId),
    };
    await this.validate(applicationId, data);
    const id = await this.repo.createManual(applicationId, data);
    return this.getOrFail(id, applicationId);
  }

  async update(
    id: string,
    applicationSlug: string,
    c: ProduccionCalendarEventCommand,
  ) {
    const applicationId = await appIdOf(this.applications, applicationSlug);
    const current = await this.getOrFail(id, applicationId);
    const patch: Partial<ProduccionCalendarEventWrite> = {};
    if (c.eventType !== undefined)
      patch.eventType = this.eventType(c.eventType);
    if (c.title !== undefined) {
      const t = text(c.title);
      if (!t) throw new BadRequestException('El título es obligatorio');
      patch.title = t;
    }
    if (c.description !== undefined) patch.description = text(c.description);
    if (c.location !== undefined) patch.location = text(c.location);
    if (c.startsAt !== undefined) patch.startsAt = toIso('inicio', c.startsAt);
    if (c.endsAt !== undefined)
      patch.endsAt = c.endsAt ? toIso('fin', c.endsAt) : null;
    if (c.allDay !== undefined) patch.allDay = c.allDay;
    if (c.orderId !== undefined) patch.orderId = text(c.orderId);
    if (c.workOrderId !== undefined) patch.workOrderId = text(c.workOrderId);
    await this.validate(applicationId, {
      startsAt: patch.startsAt ?? current.startsAt,
      endsAt: patch.endsAt !== undefined ? patch.endsAt : current.endsAt,
      orderId: patch.orderId !== undefined ? patch.orderId : current.orderId,
      workOrderId:
        patch.workOrderId !== undefined
          ? patch.workOrderId
          : current.workOrderId,
      // Solo se revalidan los vínculos que cambian.
      changed: {
        orderId: patch.orderId !== undefined,
        workOrderId: patch.workOrderId !== undefined,
      },
    });
    await this.repo.updateManual(id, patch);
    return this.getOrFail(id, applicationId);
  }

  async delete(id: string, applicationSlug: string) {
    const applicationId = await appIdOf(this.applications, applicationSlug);
    await this.getOrFail(id, applicationId);
    await this.repo.deleteManual(id);
  }

  private async getOrFail(id: string, applicationId: string) {
    const row = await this.repo.findManual(id);
    if (!row || row.applicationId !== applicationId)
      throw new NotFoundException('Evento no encontrado');
    return row;
  }

  private eventType(v: string): ProduccionCalendarEventType {
    const t = v.trim().toUpperCase();
    if (!(CALENDAR_EVENT_TYPES as readonly string[]).includes(t))
      throw new BadRequestException(
        `El tipo de evento debe ser ${CALENDAR_EVENT_TYPES.join(', ')}`,
      );
    return t as ProduccionCalendarEventType;
  }

  private async validate(
    applicationId: string,
    d: {
      startsAt: string;
      endsAt: string | null;
      orderId: string | null;
      workOrderId: string | null;
      changed?: { orderId: boolean; workOrderId: boolean };
    },
  ) {
    if (d.endsAt && Date.parse(d.endsAt) < Date.parse(d.startsAt))
      throw new BadRequestException(
        'La fecha de fin no puede ser anterior al inicio',
      );
    if (
      d.orderId &&
      (d.changed?.orderId ?? true) &&
      !(await this.repo.orderExists(applicationId, d.orderId))
    )
      throw new BadRequestException('El pedido indicado no existe');
    if (
      d.workOrderId &&
      (d.changed?.workOrderId ?? true) &&
      !(await this.repo.workOrderExists(applicationId, d.workOrderId))
    )
      throw new BadRequestException('La orden de trabajo indicada no existe');
  }
}
