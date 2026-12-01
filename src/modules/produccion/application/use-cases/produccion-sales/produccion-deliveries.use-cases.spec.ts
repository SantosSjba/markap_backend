import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { ProduccionDecisionRequiredException } from '../../exceptions/produccion-decision-required.exception';
import { limaTodayIso } from '../../../domain/sales/quotation-rules';
import {
  CancelProduccionDeliveryUseCase,
  CreateProduccionDeliveryUseCase,
  ListProduccionDeliveriesUseCase,
  MarkProduccionDeliveryDeliveredUseCase,
  SetProduccionDeliverySignedGuideUseCase,
  UpdateProduccionDeliveryUseCase,
} from './produccion-deliveries.use-cases';
import {
  CancelProduccionOrderUseCase,
  GetProduccionOrderByIdUseCase,
} from './produccion-orders.use-cases';
import {
  FakeDeliveryRepo,
  orderLine,
  orderRecord,
  payment,
  setupOrders,
  YEAR,
} from './produccion-sales.fakes-spec';

const SLUG = 'produccion';

async function rejectWith(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    return e as Error;
  }
  throw new Error('se esperaba un error');
}

/** Pedido CONFIRMED: ol1 = 2 mesas a fabricar (2000), ol2 = 1 mesa desde stock (1000). Total 3000. */
const guideStorage = {
  findByIdWithMeta: (id: string) =>
    Promise.resolve(
      id === 'arch1'
        ? { id: 'arch1', module: 'produccion-documents' }
        : id === 'ajeno'
          ? { id: 'ajeno', module: 'alquileres-rentals' }
          : null,
    ),
} as unknown as import('../../../../../shared/application/ports/file-storage.port').FileStoragePort;

function setup(opts: { paid?: number } = {}) {
  const ctx = setupOrders();
  ctx.repo.put(
    orderRecord({
      status: 'READY',
      lines: [
        orderLine({ id: 'ol1', quantity: 2 }),
        orderLine({ id: 'ol2', quantity: 1, fromStock: true, sortOrder: 1 }),
      ],
      payments: opts.paid != null ? [payment({ amount: opts.paid })] : [],
    }),
  );
  const deliveries = new FakeDeliveryRepo(ctx.repo);
  return {
    ...ctx,
    deliveries,
    create: new CreateProduccionDeliveryUseCase(deliveries, ctx.support),
    update: new UpdateProduccionDeliveryUseCase(deliveries, ctx.support),
    markDelivered: new MarkProduccionDeliveryDeliveredUseCase(
      deliveries,
      ctx.support,
      guideStorage,
    ),
    cancel: new CancelProduccionDeliveryUseCase(deliveries),
  };
}

describe('Entregas parciales', () => {
  it('crea ENT-<año>-<APELLIDO>-nnnn con sus líneas', async () => {
    const { create } = setup();
    const res = await create.execute(SLUG, {
      orderId: 'o1',
      deliveryType: 'INSTALLATION',
      scheduledAt: '2026-12-01',
      contactPhone: '999888777',
      deliveryCost: 80,
      lines: [{ orderLineId: 'ol1', quantity: 1 }],
    });
    expect(res.code).toBe(`ENT-${YEAR}-QUISPE-0001`);
    expect(res).toMatchObject({
      status: 'SCHEDULED',
      deliveryType: 'INSTALLATION',
      deliveryCost: 80,
      currency: 'PEN',
      linesSummary: '1× Mesa comedor',
    });
  });

  it('líneas que exceden lo pendiente → 400 (programadas + entregadas cuentan; canceladas no)', async () => {
    const { create, cancel } = setup();
    const first = await create.execute(SLUG, {
      orderId: 'o1',
      lines: [{ orderLineId: 'ol1', quantity: 2 }],
    });
    const err = await rejectWith(
      create.execute(SLUG, {
        orderId: 'o1',
        lines: [{ orderLineId: 'ol1', quantity: 1 }],
      }),
    );
    expect(err).toBeInstanceOf(BadRequestException);
    expect(err.message).toContain('quedan 0 por entregar');

    const over = await rejectWith(
      create.execute(SLUG, {
        orderId: 'o1',
        lines: [{ orderLineId: 'ol2', quantity: 5 }],
      }),
    );
    expect(over).toBeInstanceOf(BadRequestException);

    // al cancelar la primera, las cantidades se liberan
    await cancel.execute(first.id, SLUG);
    const again = await create.execute(SLUG, {
      orderId: 'o1',
      lines: [{ orderLineId: 'ol1', quantity: 2 }],
    });
    expect(again.status).toBe('SCHEDULED');
  });

  it('sin líneas → 400; pedido pendiente → 409', async () => {
    const { create, repo } = setup();
    await expect(
      create.execute(SLUG, { orderId: 'o1', lines: [] }),
    ).rejects.toThrow(BadRequestException);
    repo.orders.get('o1')!.status = 'PENDING';
    await expect(
      create.execute(SLUG, {
        orderId: 'o1',
        lines: [{ orderLineId: 'ol1', quantity: 1 }],
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('PATCH reemplaza líneas revalidando sin contar la propia entrega', async () => {
    const { create, update } = setup();
    const d = await create.execute(SLUG, {
      orderId: 'o1',
      lines: [{ orderLineId: 'ol1', quantity: 1 }],
    });
    const res = await update.execute(d.id, SLUG, {
      lines: [{ orderLineId: 'ol1', quantity: 2 }],
      recipientName: 'Ana',
    });
    expect(res.lines).toEqual([expect.objectContaining({ quantity: 2 })]);
    expect(res.recipientName).toBe('Ana');
    await expect(
      update.execute(d.id, SLUG, {
        lines: [{ orderLineId: 'ol1', quantity: 3 }],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('marcar entregada con saldo pendiente y sin balanceOverrideReason → 409', async () => {
    const { create, markDelivered, deliveries } = setup({ paid: 1000 });
    const d = await create.execute(SLUG, {
      orderId: 'o1',
      lines: [{ orderLineId: 'ol1', quantity: 1 }],
    });
    const err = await rejectWith(markDelivered.execute(d.id, SLUG, {}));
    expect(err).toBeInstanceOf(ProduccionDecisionRequiredException);
    expect((err as ProduccionDecisionRequiredException).payload).toEqual({
      requiresBalanceOverride: true,
      pending: 2000,
      currency: 'PEN',
    });
    expect(deliveries.deliveries.get(d.id)!.status).toBe('SCHEDULED');

    const ok = await markDelivered.execute(d.id, SLUG, {
      balanceOverrideReason: 'Cliente paga contra entrega final',
    });
    expect(ok).toMatchObject({
      status: 'DELIVERED',
      balanceOverrideReason: 'Cliente paga contra entrega final',
    });
  });

  it('entregar una línea fromStock descuenta finishedStockQty', async () => {
    const { create, markDelivered, repo, deliveries } = setup({ paid: 3000 });
    const d = await create.execute(SLUG, {
      orderId: 'o1',
      lines: [{ orderLineId: 'ol2', quantity: 1 }],
    });
    await markDelivered.execute(d.id, SLUG, {});
    expect(repo.furniture.get('cat1')!.finishedStockQty).toBe(2);
    expect(deliveries.markedDelivered[0].input.stockDecrements).toEqual([
      { furnitureId: 'cat1', furnitureName: 'Mesa comedor', quantity: 1 },
    ]);
    expect(repo.orders.get('o1')!.status).toBe('READY');
  });

  it('stock terminado insuficiente al entregar → 409', async () => {
    const { create, markDelivered, repo } = setup({ paid: 3000 });
    const d = await create.execute(SLUG, {
      orderId: 'o1',
      lines: [{ orderLineId: 'ol2', quantity: 1 }],
    });
    repo.furniture.get('cat1')!.finishedStockQty = 0;
    const err = await rejectWith(markDelivered.execute(d.id, SLUG, {}));
    expect(err).toBeInstanceOf(ConflictException);
    expect(err.message).toBe('Stock terminado insuficiente de Mesa comedor');
  });

  it('cuando todo está entregado el pedido pasa a DELIVERED', async () => {
    const { create, markDelivered, repo, support } = setup({ paid: 3000 });
    const d1 = await create.execute(SLUG, {
      orderId: 'o1',
      lines: [
        { orderLineId: 'ol1', quantity: 1 },
        { orderLineId: 'ol2', quantity: 1 },
      ],
    });
    const d2 = await create.execute(SLUG, {
      orderId: 'o1',
      lines: [{ orderLineId: 'ol1', quantity: 1 }],
    });
    await markDelivered.execute(d1.id, SLUG, {});
    expect(repo.orders.get('o1')!.status).toBe('READY');
    await markDelivered.execute(d2.id, SLUG, {
      deliveredAt: '2026-11-22T15:00:00.000Z',
    });
    expect(repo.orders.get('o1')!.status).toBe('DELIVERED');
    const order = await new GetProduccionOrderByIdUseCase(support).execute(
      'o1',
      SLUG,
    );
    expect(order.fullyDelivered).toBe(true);
    expect(order.lines.map((l) => [l.deliveredQty, l.pendingQty])).toEqual([
      [2, 0],
      [1, 0],
    ]);
  });

  it('solo se marca entregada una entrega programada', async () => {
    const { create, markDelivered, cancel } = setup({ paid: 3000 });
    const d = await create.execute(SLUG, {
      orderId: 'o1',
      lines: [{ orderLineId: 'ol1', quantity: 1 }],
    });
    await cancel.execute(d.id, SLUG);
    await expect(markDelivered.execute(d.id, SLUG, {})).rejects.toThrow(
      ConflictException,
    );
  });

  it('listado: overdue → overdueBefore = hoy (Lima)', async () => {
    const { deliveries } = setup();
    await new ListProduccionDeliveriesUseCase(deliveries).execute({
      applicationSlug: SLUG,
      page: 1,
      limit: 20,
      overdue: true,
      from: '2026-11-01',
    });
    expect(deliveries.lastList).toMatchObject({
      overdueBefore: limaTodayIso(),
      from: '2026-11-01',
    });
  });
});

describe('Correcciones de revisión (ronda 1) — entregas', () => {
  it('(6) cancelar el pedido cancela sus entregas programadas y libera cantidades', async () => {
    const { create, deliveries, support, markDelivered } = setup({
      paid: 3000,
    });
    const delivered = await create.execute(SLUG, {
      orderId: 'o1',
      lines: [{ orderLineId: 'ol2', quantity: 1 }],
    });
    await markDelivered.execute(delivered.id, SLUG, {});
    const scheduled = await create.execute(SLUG, {
      orderId: 'o1',
      lines: [{ orderLineId: 'ol1', quantity: 2 }],
    });
    const res = await new CancelProduccionOrderUseCase(support).execute(
      'o1',
      SLUG,
      { refundDecision: 'KEEP_CREDIT' },
    );
    expect(res.cancelledDeliveries).toBe(1);
    expect(deliveries.deliveries.get(scheduled.id)!.status).toBe('CANCELLED');
    expect(deliveries.deliveries.get(delivered.id)!.status).toBe('DELIVERED');
    expect(res.order.lines[0]).toMatchObject({ scheduledQty: 0 });
  });

  it('(6) PATCH de entrega con el pedido cancelado → 409 aunque no cambien las líneas', async () => {
    const { create, update, deliveries } = setup();
    const d = await create.execute(SLUG, {
      orderId: 'o1',
      lines: [{ orderLineId: 'ol1', quantity: 1 }],
    });
    deliveries.deliveries.get(d.id)!.orderStatus = 'CANCELLED';
    const err = await rejectWith(
      update.execute(d.id, SLUG, { recipientName: 'Ana' }),
    );
    expect(err).toBeInstanceOf(ConflictException);
    expect(err.message).toContain('entregado o cancelado');
  });
});

describe('Guía firmada de la entrega', () => {
  const storage = {
    findByIdWithMeta: (id: string) =>
      Promise.resolve(
        id === 'arch1'
          ? { id: 'arch1', module: 'produccion-documents' }
          : id === 'ajeno'
            ? { id: 'ajeno', module: 'alquileres-rentals' }
            : null,
      ),
  } as unknown as import('../../../../../shared/application/ports/file-storage.port').FileStoragePort;

  async function scheduled() {
    const ctx = setup({ paid: 3000 });
    const d = await ctx.create.execute(SLUG, {
      orderId: 'o1',
      lines: [{ orderLineId: 'ol1', quantity: 1 }],
    });
    return {
      ...ctx,
      id: d.id,
      signedGuide: new SetProduccionDeliverySignedGuideUseCase(
        ctx.deliveries,
        storage,
      ),
    };
  }

  it('guarda el archivo subido antes de entregar y mark-delivered lo conserva', async () => {
    const { id, signedGuide, markDelivered } = await scheduled();
    const res = await signedGuide.execute(id, SLUG, { archivoId: 'arch1' });
    expect(res.signedGuideArchivoId).toBe('arch1');
    const done = await markDelivered.execute(id, SLUG, {});
    expect(done.status).toBe('DELIVERED');
    expect(done.signedGuideArchivoId).toBe('arch1');
  });

  it('también se puede adjuntar después de entregada', async () => {
    const { id, signedGuide, markDelivered } = await scheduled();
    await markDelivered.execute(id, SLUG, {});
    const res = await signedGuide.execute(id, SLUG, { archivoId: 'arch1' });
    expect(res.status).toBe('DELIVERED');
    expect(res.signedGuideArchivoId).toBe('arch1');
  });

  it('rechaza un archivo de otro módulo (400 «Archivo no válido»)', async () => {
    const { id, signedGuide } = await scheduled();
    const err = await rejectWith(
      signedGuide.execute(id, SLUG, { archivoId: 'ajeno' }),
    );
    expect(err).toBeInstanceOf(BadRequestException);
    expect(err.message).toBe('Archivo no válido');
  });

  it('rechaza un archivo inexistente (400) y una entrega cancelada (409)', async () => {
    const { id, signedGuide, cancel } = await scheduled();
    expect(
      await rejectWith(signedGuide.execute(id, SLUG, { archivoId: 'nope' })),
    ).toBeInstanceOf(BadRequestException);
    await cancel.execute(id, SLUG);
    expect(
      await rejectWith(signedGuide.execute(id, SLUG, { archivoId: 'arch1' })),
    ).toBeInstanceOf(ConflictException);
  });
});

describe('Correcciones de revisión final (entregas)', () => {
  it('(B6) mark-delivered con una guía de otro módulo → 400 y la entrega sigue programada', async () => {
    const ctx = setup({ paid: 3000 });
    const d = await ctx.create.execute(SLUG, {
      orderId: 'o1',
      lines: [{ orderLineId: 'ol1', quantity: 1 }],
    });
    const err = await rejectWith(
      ctx.markDelivered.execute(d.id, SLUG, { signedGuideArchivoId: 'ajeno' }),
    );
    expect(err).toBeInstanceOf(BadRequestException);
    expect(err.message).toBe('Archivo no válido');
    const ok = await ctx.markDelivered.execute(d.id, SLUG, {
      signedGuideArchivoId: 'arch1',
    });
    expect(ok).toMatchObject({
      status: 'DELIVERED',
      signedGuideArchivoId: 'arch1',
    });
  });

  it('(B9) assertCanAttach valida la entrega antes de subir: inexistente 404, cancelada 409', async () => {
    const ctx = setup({ paid: 3000 });
    const d = await ctx.create.execute(SLUG, {
      orderId: 'o1',
      lines: [{ orderLineId: 'ol1', quantity: 1 }],
    });
    const uc = new SetProduccionDeliverySignedGuideUseCase(
      ctx.deliveries,
      guideStorage,
    );
    await expect(uc.assertCanAttach(d.id, SLUG)).resolves.toBeDefined();
    expect(await rejectWith(uc.assertCanAttach('nope', SLUG))).toBeInstanceOf(
      NotFoundException,
    );
    expect(
      await rejectWith(uc.assertCanAttach(d.id, 'alquileres')),
    ).toBeInstanceOf(BadRequestException);
    await ctx.cancel.execute(d.id, SLUG);
    expect(await rejectWith(uc.assertCanAttach(d.id, SLUG))).toBeInstanceOf(
      ConflictException,
    );
  });
});
