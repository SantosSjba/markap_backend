import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { ApplicationRepository } from '../../../../identity/domain/repositories/application.repository';
import { limaTodayIso } from '../../../domain/sales/quotation-rules';
import type {
  ProduccionCalendarDerivedRows,
  ProduccionCalendarEventRecord,
  ProduccionCalendarEventWrite,
  ProduccionCalendarRepository,
} from '../../../domain/repositories/produccion-calendar.repository';
import {
  GetProduccionCalendarUseCase,
  ProduccionCalendarEventsUseCases,
} from './produccion-calendar.use-cases';

const SLUG = 'produccion';
const applications = {
  findBySlug: () => Promise.resolve({ id: 'app1' }),
} as unknown as ApplicationRepository;

class FakeCalendarRepo implements ProduccionCalendarRepository {
  events = new Map<string, ProduccionCalendarEventRecord>();
  derived: ProduccionCalendarDerivedRows = {
    workOrders: [],
    deliveries: [],
    quotations: [],
    orders: [],
  };
  derivedCalls = 0;
  includeUndated: boolean | null = null;
  seq = 0;

  // La ventana SQL es un superconjunto; el caso de uso filtra por día de Lima.
  listManual() {
    return Promise.resolve([...this.events.values()]);
  }
  findDerived(_a: string, _r: unknown, includeUndated: boolean) {
    this.derivedCalls += 1;
    this.includeUndated = includeUndated;
    return Promise.resolve(this.derived);
  }
  findManual(id: string) {
    return Promise.resolve(this.events.get(id) ?? null);
  }
  createManual(applicationId: string, data: ProduccionCalendarEventWrite) {
    this.seq += 1;
    const id = `e${this.seq}`;
    this.events.set(id, {
      id,
      applicationId,
      ...data,
      createdAt: '',
      updatedAt: '',
    });
    return Promise.resolve(id);
  }
  updateManual(id: string, patch: Partial<ProduccionCalendarEventWrite>) {
    Object.assign(this.events.get(id)!, patch);
    return Promise.resolve();
  }
  deleteManual(id: string) {
    this.events.delete(id);
    return Promise.resolve();
  }
  orderExists(_a: string, id: string) {
    return Promise.resolve(id === 'o1');
  }
  workOrderExists(_a: string, id: string) {
    return Promise.resolve(id === 'w1');
  }
}

async function rejectWith(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    return e as Error;
  }
  throw new Error('se esperaba un error');
}

function setup() {
  const repo = new FakeCalendarRepo();
  return {
    repo,
    calendar: new GetProduccionCalendarUseCase(repo, applications),
    events: new ProduccionCalendarEventsUseCases(repo, applications),
  };
}

describe('Calendario de Producción', () => {
  it('mezcla eventos manuales y derivados del rango, ordenados por fecha', async () => {
    const { repo, calendar, events } = setup();
    await events.create(SLUG, {
      eventType: 'MEASUREMENT',
      title: 'Toma de medidas Quispe',
      startsAt: '2026-12-03T15:00:00.000Z',
      orderId: 'o1',
    });
    await events.create(SLUG, {
      title: 'Fuera de rango',
      startsAt: '2027-03-01T10:00:00.000Z',
    });
    repo.derived = {
      workOrders: [
        {
          id: 'w1',
          code: 'OT-2026-QUISPE-0001',
          status: 'IN_PROGRESS',
          clientName: 'Quispe',
          scheduledStart: '2026-12-01T00:00:00.000Z',
          scheduledEnd: null,
          dueAt: '2026-12-10T00:00:00.000Z',
        },
        {
          id: 'w2',
          code: 'OT-CERRADA',
          status: 'COMPLETED',
          clientName: null,
          scheduledStart: '2026-12-02T00:00:00.000Z',
          scheduledEnd: null,
          dueAt: null,
        },
      ],
      deliveries: [
        {
          id: 'd1',
          code: 'ENT-1',
          status: 'SCHEDULED',
          scheduledAt: '2026-12-05T14:00:00.000Z',
          orderCode: 'PED-1',
          clientName: 'Quispe',
        },
        {
          id: 'd2',
          code: 'ENT-2',
          status: 'CANCELLED',
          scheduledAt: '2026-12-05T14:00:00.000Z',
          orderCode: 'PED-1',
          clientName: 'Quispe',
        },
      ],
      quotations: [
        {
          id: 'q1',
          code: 'COT-1',
          status: 'SENT',
          validUntil: '2026-12-20T00:00:00.000Z',
          clientName: 'Rojas',
        },
        {
          id: 'q2',
          code: 'COT-2',
          status: 'ACCEPTED',
          validUntil: '2026-12-20T00:00:00.000Z',
          clientName: 'Rojas',
        },
      ],
      orders: [
        {
          id: 'o1',
          code: 'PED-1',
          status: 'READY',
          clientName: 'Quispe',
          currency: 'PEN',
          promisedDeliveryAt: '2026-12-15T00:00:00.000Z',
          discountAmount: 0,
          igvEnabled: false,
          igvPercent: 18,
          depositPercent: 50,
          lines: [{ quantity: 2, unitPrice: 500, discountPercent: null }],
          payments: [{ kind: 'DEPOSIT', amount: 400, status: 'PAID' }],
        },
        {
          id: 'o2',
          code: 'PED-2',
          status: 'READY',
          clientName: 'Rojas',
          currency: 'PEN',
          promisedDeliveryAt: '2026-12-16T00:00:00.000Z',
          discountAmount: 0,
          igvEnabled: false,
          igvPercent: 18,
          depositPercent: 50,
          lines: [{ quantity: 1, unitPrice: 500, discountPercent: null }],
          payments: [{ kind: 'DEPOSIT', amount: 500, status: 'PAID' }],
        },
      ],
    };

    const { events: list } = await calendar.execute(SLUG, {
      from: '2026-12-01',
      to: '2026-12-31',
    });

    expect(list.map((e) => `${e.source}:${e.date.slice(0, 10)}`)).toEqual([
      'WO_START:2026-12-01',
      'MANUAL:2026-12-03',
      'DELIVERY:2026-12-05',
      'WO_END:2026-12-10',
      'BALANCE_DUE:2026-12-15',
      'QUOTE_EXPIRY:2026-12-20',
    ]);
    const manual = list.find((e) => e.source === 'MANUAL')!;
    expect(manual).toMatchObject({
      eventType: 'MEASUREMENT',
      link: { kind: 'order', id: 'o1' },
    });
    expect(list.find((e) => e.source === 'WO_END')).toMatchObject({
      link: { kind: 'workOrder', id: 'w1' },
      meta: { code: 'OT-2026-QUISPE-0001', clientName: 'Quispe' },
    });
    const due = list.find((e) => e.source === 'BALANCE_DUE')!;
    expect(due.link).toEqual({ kind: 'order', id: 'o1' });
    expect(due.title).toContain('PEN 600.00');
    expect(list.find((e) => e.source === 'DELIVERY')).toMatchObject({
      allDay: false,
      link: { kind: 'delivery', id: 'd1' },
    });
    // Una sola consulta de derivados (sin N+1).
    expect(repo.derivedCalls).toBe(1);
  });

  it('ubica por día de Lima: entrega 20:00 Lima del último día entra; 23:00 Lima también', async () => {
    const { repo, calendar } = setup();
    repo.derived.deliveries = [
      {
        id: 'd1',
        code: 'ENT-1',
        status: 'SCHEDULED',
        // 20:00 Lima del 31-dic = 01:00Z del 1-ene.
        scheduledAt: '2027-01-01T01:00:00.000Z',
        orderCode: 'PED-1',
        clientName: 'Quispe',
      },
      {
        id: 'd2',
        code: 'ENT-2',
        status: 'SCHEDULED',
        // 01:00 Lima del 1-ene: ya es del mes siguiente.
        scheduledAt: '2027-01-01T06:00:00.000Z',
        orderCode: 'PED-1',
        clientName: 'Quispe',
      },
    ];
    const dec = await calendar.execute(SLUG, {
      from: '2026-12-01',
      to: '2026-12-31',
    });
    expect(dec.events.map((e) => e.id)).toEqual(['DELIVERY:d1']);
    const jan = await calendar.execute(SLUG, {
      from: '2027-01-01',
      to: '2027-01-31',
    });
    expect(jan.events.map((e) => e.id)).toEqual(['DELIVERY:d2']);
  });

  it('un evento manual que empezó antes y termina dentro del rango aparece', async () => {
    const { calendar, events } = setup();
    await events.create(SLUG, {
      title: 'Instalación larga',
      eventType: 'INSTALLATION',
      startsAt: '2026-11-29T15:00:00Z',
      endsAt: '2026-12-02T15:00:00Z',
    });
    await events.create(SLUG, {
      title: 'Sin fin y previo',
      startsAt: '2026-11-29T15:00:00Z',
    });
    const res = await calendar.execute(SLUG, {
      from: '2026-12-01',
      to: '2026-12-31',
    });
    expect(res.events.map((e) => e.title)).toEqual(['Instalación larga']);
  });

  it('un pedido listo sin fecha prometida con saldo cae «hoy» si hoy está en el rango', async () => {
    const { repo, calendar } = setup();
    const today = limaTodayIso();
    repo.derived.orders = [
      {
        id: 'o9',
        code: 'PED-9',
        status: 'DELIVERED',
        clientName: 'Soto',
        currency: 'USD',
        promisedDeliveryAt: null,
        discountAmount: 0,
        igvEnabled: false,
        igvPercent: 18,
        depositPercent: 50,
        lines: [{ quantity: 1, unitPrice: 100, discountPercent: null }],
        payments: [],
      },
    ];
    const inRange = await calendar.execute(SLUG, { from: today, to: today });
    expect(repo.includeUndated).toBe(true);
    expect(inRange.events).toHaveLength(1);
    expect(inRange.events[0].date.slice(0, 10)).toBe(today);
    const out = await calendar.execute(SLUG, {
      from: '2020-01-01',
      to: '2020-01-31',
    });
    expect(repo.includeUndated).toBe(false);
    expect(out.events).toHaveLength(0);
  });

  it('rango mayor a 93 días → 400; rango válido de 93 días pasa', async () => {
    const { calendar } = setup();
    const err = await rejectWith(
      calendar.execute(SLUG, { from: '2026-01-01', to: '2026-04-05' }),
    );
    expect(err).toBeInstanceOf(BadRequestException);
    expect(err.message).toContain('93');
    await expect(
      calendar.execute(SLUG, { from: '2026-01-01', to: '2026-04-03' }),
    ).resolves.toEqual({ events: [] });
  });

  it('exige from y to válidos y en orden', async () => {
    const { calendar } = setup();
    expect(
      await rejectWith(calendar.execute(SLUG, { from: '2026-01-01' })),
    ).toBeInstanceOf(BadRequestException);
    expect(
      await rejectWith(
        calendar.execute(SLUG, { from: '2026-02-01', to: '2026-01-01' }),
      ),
    ).toBeInstanceOf(BadRequestException);
  });
});

describe('Eventos manuales', () => {
  it('valida fin ≥ inicio y vínculos de la aplicación', async () => {
    const { events } = setup();
    expect(
      await rejectWith(
        events.create(SLUG, {
          title: 'X',
          startsAt: '2026-12-03T15:00:00Z',
          endsAt: '2026-12-03T14:00:00Z',
        }),
      ),
    ).toBeInstanceOf(BadRequestException);
    expect(
      await rejectWith(
        events.create(SLUG, {
          title: 'X',
          startsAt: '2026-12-03T15:00:00Z',
          orderId: 'ajeno',
        }),
      ),
    ).toBeInstanceOf(BadRequestException);
    expect(
      await rejectWith(
        events.create(SLUG, {
          title: 'X',
          startsAt: '2026-12-03T15:00:00Z',
          workOrderId: 'ajena',
        }),
      ),
    ).toBeInstanceOf(BadRequestException);
    expect(
      await rejectWith(
        events.create(SLUG, {
          title: 'X',
          eventType: 'BODA',
          startsAt: '2026-12-03T15:00:00Z',
        }),
      ),
    ).toBeInstanceOf(BadRequestException);
  });

  it('CRUD: crea, edita, borra y responde 404 si no existe', async () => {
    const { events } = setup();
    const created = await events.create(SLUG, {
      eventType: 'MEETING',
      title: 'Reunión',
      startsAt: '2026-12-03T15:00:00Z',
      workOrderId: 'w1',
    });
    expect(created).toMatchObject({ eventType: 'MEETING', workOrderId: 'w1' });
    const upd = await events.update(created.id, SLUG, {
      title: 'Reunión cliente',
      endsAt: '2026-12-03T16:00:00Z',
    });
    expect(upd.title).toBe('Reunión cliente');
    expect(
      await rejectWith(
        events.update(created.id, SLUG, { endsAt: '2026-12-03T10:00:00Z' }),
      ),
    ).toBeInstanceOf(BadRequestException);
    await events.delete(created.id, SLUG);
    expect(await rejectWith(events.getById(created.id, SLUG))).toBeInstanceOf(
      NotFoundException,
    );
  });
});
