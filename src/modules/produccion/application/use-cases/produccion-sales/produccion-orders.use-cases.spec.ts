import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type { FileStoragePort } from '../../../../../shared/application/ports/file-storage.port';
import { ProduccionDecisionRequiredException } from '../../exceptions/produccion-decision-required.exception';
import type { CreateProduccionPurchaseOrderPayload } from '../../../domain/repositories/produccion-purchase-order.repository';
import type { ProduccionWorkOrderRepository } from '../../../domain/repositories/produccion-work-order.repository';
import {
  addDaysToIsoDate,
  limaTodayIso,
} from '../../../domain/sales/quotation-rules';
import {
  AddProduccionOrderLineUseCase,
  CancelProduccionOrderUseCase,
  ConfirmProduccionOrderUseCase,
  CreateProduccionOrderPaymentUseCase,
  CreateProduccionOrderUseCase,
  CreateWorkOrderFromProduccionOrderUseCase,
  DeleteProduccionOrderLineUseCase,
  GetProduccionOrderByIdUseCase,
  GetProduccionOrderMaterialRequirementsUseCase,
  ListProduccionOrderPaymentsUseCase,
  ListProduccionOrdersUseCase,
  SuggestProduccionOrderPurchasesUseCase,
  UpdateProduccionOrderLineUseCase,
  UpdateProduccionOrderPaymentUseCase,
  UpdateProduccionOrderUseCase,
  VoidProduccionOrderPaymentUseCase,
} from './produccion-orders.use-cases';
import {
  orderLine,
  orderRecord,
  payment,
  setupOrders,
  YEAR,
} from './produccion-sales.fakes-spec';
import { FakeWorkOrderRepo } from '../produccion-work-orders/produccion-work-orders.fakes-spec';

const NOT_PENDING =
  'Solo se puede editar un pedido pendiente (antes de confirmarlo)';
const RATE = 'Indica el tipo de cambio del pedido';
const SLUG = 'produccion';

/** Archivos subidos por Producción terminan en `prod`; `a-otro` es de otro módulo. */
const storage = {
  findByIdWithMeta: (id: string) =>
    Promise.resolve(
      id.endsWith('prod')
        ? { id, module: 'produccion-orders' }
        : id === 'a-otro'
          ? { id, module: 'alquileres-contratos' }
          : null,
    ),
} as unknown as FileStoragePort;

async function rejectWith(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    return e as Error;
  }
  throw new Error('se esperaba un error');
}

describe('Pedido directo', () => {
  it('crea PED-<año>-<APELLIDO>-nnnn con los defaults de configuración', async () => {
    const { repo, support } = setupOrders();
    const res = await new CreateProduccionOrderUseCase(support).execute(SLUG, {
      clientId: 'c1',
    });
    expect(res.code).toBe(`PED-${YEAR}-QUISPE-0001`);
    expect(res).toMatchObject({
      status: 'PENDING',
      currency: 'PEN',
      exchangeRate: null,
      igvEnabled: true,
      igvPercent: 18,
      depositPercent: 50,
      quotation: null,
      workOrder: null,
    });
    expect(res.promisedDeliveryAt?.slice(0, 10)).toBe(
      addDaysToIsoDate(limaTodayIso(), 20),
    );
    expect(repo.orders.size).toBe(1);
  });

  it('USD sin tipo de cambio → 400 «Indica el tipo de cambio del pedido»', async () => {
    const { support } = setupOrders();
    const uc = new CreateProduccionOrderUseCase(support);
    const err = await rejectWith(
      uc.execute(SLUG, { clientId: 'c1', currency: 'USD' }),
    );
    expect(err).toBeInstanceOf(BadRequestException);
    expect(err.message).toBe(RATE);
    const ok = await uc.execute(SLUG, {
      clientId: 'c1',
      currency: 'USD',
      exchangeRate: 3.75,
    });
    expect(ok).toMatchObject({ currency: 'USD', exchangeRate: 3.75 });
  });

  it('cambiar la moneda a USD sin TC en PATCH → 400; solo notas fuera de PENDING', async () => {
    const { repo, support } = setupOrders();
    repo.put(orderRecord());
    const uc = new UpdateProduccionOrderUseCase(support);
    await expect(uc.execute('o1', SLUG, { currency: 'USD' })).rejects.toThrow(
      RATE,
    );
    repo.orders.get('o1')!.status = 'CONFIRMED';
    await expect(
      uc.execute('o1', SLUG, { discountAmount: 10 }),
    ).rejects.toThrow(new ConflictException(NOT_PENDING));
    const res = await uc.execute('o1', SLUG, { notes: 'Llamar antes' });
    expect(res.notes).toBe('Llamar antes');
  });

  it('líneas CATALOG / CUSTOM solo en PENDING; CUSTOM crea ficha MED sin cotización', async () => {
    const { repo, support } = setupOrders();
    repo.put(orderRecord());
    const add = new AddProduccionOrderLineUseCase(support);
    const res = await add.execute('o1', SLUG, {
      kind: 'CATALOG',
      furnitureId: 'cat1',
      quantity: 2,
      unitPrice: 1000,
    });
    expect(res.lines[0]).toMatchObject({
      kind: 'CATALOG',
      description: 'Mesa comedor',
      dimensionsText: '180×90×75 cm',
      fromStock: false,
    });
    const custom = await add.execute('o1', SLUG, {
      kind: 'CUSTOM',
      custom: { name: 'Rack TV', category: 'sala', widthCm: 200 },
      quantity: 1,
      unitPrice: 1500,
    });
    expect(custom.lines[1]).toMatchObject({
      kind: 'CUSTOM',
      furnitureIsCustom: true,
      furnitureCode: `MED-${YEAR}-QUISPE-0001`,
    });
    expect(repo.customCreated[0]).toMatchObject({
      customClientName: 'Juan Quispe Mamani',
      referencePriceCurrency: 'PEN',
    });

    // fromStock solo en catálogo
    await expect(
      add.execute('o1', SLUG, {
        kind: 'CUSTOM',
        custom: { name: 'X', category: 'sala' },
        quantity: 1,
        unitPrice: 1,
        fromStock: true,
      }),
    ).rejects.toThrow(BadRequestException);

    repo.orders.get('o1')!.status = 'CONFIRMED';
    await expect(
      add.execute('o1', SLUG, {
        kind: 'CATALOG',
        furnitureId: 'cat1',
        quantity: 1,
        unitPrice: 1,
      }),
    ).rejects.toThrow(new ConflictException(NOT_PENDING));
    await expect(
      new UpdateProduccionOrderLineUseCase(support).execute(
        'o1',
        res.lines[0].id,
        SLUG,
        { quantity: 5 },
      ),
    ).rejects.toThrow(ConflictException);
    await expect(
      new DeleteProduccionOrderLineUseCase(support).execute(
        'o1',
        res.lines[0].id,
        SLUG,
      ),
    ).rejects.toThrow(ConflictException);
  });

  it('línea inexistente → 404', async () => {
    const { repo, support } = setupOrders();
    repo.put(orderRecord());
    await expect(
      new UpdateProduccionOrderLineUseCase(support).execute(
        'o1',
        'nope',
        SLUG,
        {
          quantity: 1,
        },
      ),
    ).rejects.toThrow(NotFoundException);
  });
});

describe('Confirmar pedido', () => {
  it('congela est* en líneas sin estimado y actualUnitCost (finishedStockAvgCost) en fromStock', async () => {
    const { repo, support } = setupOrders();
    repo.put(
      orderRecord({
        lines: [
          orderLine({ id: 'ol1', quantity: 1 }),
          orderLine({ id: 'ol2', quantity: 2, fromStock: true, sortOrder: 1 }),
        ],
      }),
    );
    const res = await new ConfirmProduccionOrderUseCase(support).execute(
      'o1',
      SLUG,
    );
    expect(res.status).toBe('CONFIRMED');
    expect(res.hasDeposit).toBe(false);
    expect(res.lines[0]).toMatchObject({
      estMaterialsUnitCost: 350,
      estLaborUnitCost: 130,
      estExtrasUnitCost: 20,
      estimatedUnitCost: 500,
      actualUnitCost: null,
    });
    expect(res.lines[1]).toMatchObject({
      fromStock: true,
      actualUnitCost: 420,
      estimatedUnitCost: null,
    });
  });

  it('no recalcula est* ya congelados (desde cotización) y hasDeposit con pagos', async () => {
    const { repo, support } = setupOrders();
    repo.put(
      orderRecord({
        lines: [
          orderLine({
            estMaterialsUnitCost: 300,
            estLaborUnitCost: 100,
            estExtrasUnitCost: 0,
            estimatedUnitCost: 400,
          }),
        ],
        payments: [payment({ amount: 1000 })],
      }),
    );
    const res = await new ConfirmProduccionOrderUseCase(support).execute(
      'o1',
      SLUG,
    );
    expect(res.lines[0].estimatedUnitCost).toBe(400);
    expect(res.hasDeposit).toBe(true);
  });

  it('stock terminado insuficiente → 409 con el nombre del mueble', async () => {
    const { repo, support } = setupOrders();
    repo.put(
      orderRecord({
        lines: [
          orderLine({ id: 'a', quantity: 2, fromStock: true }),
          orderLine({ id: 'b', quantity: 2, fromStock: true }),
        ],
      }),
    );
    const err = await rejectWith(
      new ConfirmProduccionOrderUseCase(support).execute('o1', SLUG),
    );
    expect(err).toBeInstanceOf(ConflictException);
    expect(err.message).toBe('Stock terminado insuficiente de Mesa comedor');
    expect(repo.orders.get('o1')!.status).toBe('PENDING');
  });

  it('moneda ≠ base sin TC → 400; sin líneas → 400; ya confirmado → 409', async () => {
    const { repo, support } = setupOrders();
    const uc = new ConfirmProduccionOrderUseCase(support);
    repo.put(
      orderRecord({
        currency: 'USD',
        exchangeRate: null,
        lines: [orderLine()],
      }),
    );
    await expect(uc.execute('o1', SLUG)).rejects.toThrow(RATE);
    repo.put(orderRecord({ id: 'o2', lines: [] }));
    await expect(uc.execute('o2', SLUG)).rejects.toThrow(BadRequestException);
    repo.put(
      orderRecord({ id: 'o3', status: 'CONFIRMED', lines: [orderLine()] }),
    );
    await expect(uc.execute('o3', SLUG)).rejects.toThrow(ConflictException);
  });
});

describe('Pagos del pedido', () => {
  function withOrder(over = {}) {
    const ctx = setupOrders();
    // 2 × 1000 sin IGV = 2000
    ctx.repo.put(orderRecord({ lines: [orderLine()], ...over }));
    return ctx;
  }

  it('pago en una moneda distinta a la del pedido → 400', async () => {
    const { support, repo } = withOrder();
    const err = await rejectWith(
      new CreateProduccionOrderPaymentUseCase(support, storage).execute(
        'o1',
        SLUG,
        {
          kind: 'DEPOSIT',
          amount: 500,
          currency: 'USD',
          paidAt: '2026-11-20',
        },
      ),
    );
    expect(err).toBeInstanceOf(BadRequestException);
    expect(err.message).toContain('moneda del pedido (PEN)');
    expect(repo.orders.get('o1')!.payments).toHaveLength(0);
  });

  it('registra el pago y devuelve el balance; método inexistente → 400', async () => {
    const { support } = withOrder();
    const uc = new CreateProduccionOrderPaymentUseCase(support, storage);
    const res = await uc.execute('o1', SLUG, {
      kind: 'DEPOSIT',
      amount: 500,
      currency: 'PEN',
      paidAt: '2026-11-20',
      methodCode: 'TRANSFER',
      reference: 'OP-123',
    });
    expect(res.payment).toMatchObject({
      kind: 'DEPOSIT',
      amount: 500,
      status: 'PAID',
      methodCode: 'TRANSFER',
    });
    expect(res.balance).toEqual({ paid: 500, pending: 1500, paidPercent: 25 });
    await expect(
      uc.execute('o1', SLUG, {
        kind: 'PARTIAL',
        amount: 10,
        currency: 'PEN',
        paidAt: '2026-11-20',
        methodCode: 'BITCOIN',
      }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      uc.execute('o1', SLUG, {
        kind: 'PARTIAL',
        amount: 0,
        currency: 'PEN',
        paidAt: '2026-11-20',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('pedido cancelado solo admite REFUND', async () => {
    const { support } = withOrder({
      status: 'CANCELLED',
      payments: [payment({ amount: 500 })],
    });
    const uc = new CreateProduccionOrderPaymentUseCase(support, storage);
    await expect(
      uc.execute('o1', SLUG, {
        kind: 'PARTIAL',
        amount: 100,
        currency: 'PEN',
        paidAt: '2026-11-20',
      }),
    ).rejects.toThrow(ConflictException);
    const res = await uc.execute('o1', SLUG, {
      kind: 'REFUND',
      amount: 500,
      currency: 'PEN',
      paidAt: '2026-11-21',
    });
    expect(res.balance.paid).toBe(0);
  });

  it('anular un pago lo pasa a VOID (no se borra) y recalcula el balance', async () => {
    const { support } = withOrder({
      payments: [
        payment({ id: 'p1', amount: 500 }),
        payment({ id: 'p2', amount: 200 }),
      ],
    });
    const res = await new VoidProduccionOrderPaymentUseCase(support).execute(
      'o1',
      'p1',
      SLUG,
      { reason: 'Voucher duplicado' },
    );
    expect(res.payment).toMatchObject({ id: 'p1', status: 'VOID' });
    expect(res.payment.notes).toContain('Voucher duplicado');
    expect(res.balance.paid).toBe(200);
    const list = await new ListProduccionOrderPaymentsUseCase(support).execute(
      'o1',
      SLUG,
    );
    expect(list.data.map((p) => [p.id, p.status])).toEqual([
      ['p1', 'VOID'],
      ['p2', 'PAID'],
    ]);
    expect(list).toMatchObject({
      currency: 'PEN',
      total: 2000,
      suggestedDeposit: 1000,
    });
    await expect(
      new VoidProduccionOrderPaymentUseCase(support).execute(
        'o1',
        'p1',
        SLUG,
        {},
      ),
    ).rejects.toThrow(ConflictException);
  });

  it('PATCH de pago solo cambia notas / referencia / método / fecha / voucher', async () => {
    const { support } = withOrder({ payments: [payment({ id: 'p1' })] });
    const res = await new UpdateProduccionOrderPaymentUseCase(
      support,
      storage,
    ).execute('o1', 'p1', SLUG, { reference: 'OP-9', methodCode: 'CASH' });
    expect(res.payment).toMatchObject({
      reference: 'OP-9',
      methodCode: 'CASH',
      amount: 100,
    });
    await expect(
      new UpdateProduccionOrderPaymentUseCase(support, storage).execute(
        'o1',
        'zz',
        SLUG,
        {
          notes: 'x',
        },
      ),
    ).rejects.toThrow(NotFoundException);
  });
});

describe('Requerimiento de materiales', () => {
  function withMaterials() {
    const ctx = setupOrders();
    const f = ctx.repo.furniture.get('cat1')!;
    f.bom = [
      {
        materialId: 'm1',
        materialName: 'Tablero',
        unit: 'plancha',
        quantity: 1,
        unitCost: 350,
      },
      {
        materialId: 'm2',
        materialName: 'Bisagra',
        unit: 'und',
        quantity: 4,
        unitCost: 5,
      },
      {
        materialId: null,
        materialName: 'Laca',
        unit: 'gal',
        quantity: 0.5,
        unitCost: 80,
      },
    ];
    ctx.repo.materials.set('m1', {
      id: 'm1',
      code: 'MAT-TABLEROS-0001',
      name: 'Tablero',
      unit: 'plancha',
      currentStock: 3,
      avgUnitCost: 340,
      lastPurchaseCost: 360,
      defaultSupplier: { id: 's1', name: 'Maderera Lima' },
    });
    ctx.repo.materials.set('m2', {
      id: 'm2',
      code: 'MAT-HERRAJES-0001',
      name: 'Bisagra',
      unit: 'und',
      currentStock: 100,
      avgUnitCost: 5,
      lastPurchaseCost: null,
      defaultSupplier: { id: 's1', name: 'Maderera Lima' },
    });
    ctx.repo.committed.set('m1', 2);
    return ctx;
  }

  it('usa la BOM × cantidad (sin líneas fromStock) y el faltante con comprometido de otras OT', async () => {
    const { repo, support } = withMaterials();
    repo.put(
      orderRecord({
        lines: [
          orderLine({ id: 'a', quantity: 2 }),
          orderLine({ id: 'b', quantity: 5, fromStock: true }),
        ],
      }),
    );
    const res = await new GetProduccionOrderMaterialRequirementsUseCase(
      support,
    ).execute('o1', SLUG);
    expect(res.source).toBe('BOM');
    expect(res.materials).toEqual([
      {
        materialId: 'm1',
        code: 'MAT-TABLEROS-0001',
        name: 'Tablero',
        unit: 'plancha',
        required: 2,
        inStock: 3,
        committed: 2,
        shortage: 1,
        defaultSupplier: { id: 's1', name: 'Maderera Lima' },
      },
      expect.objectContaining({ materialId: 'm2', required: 8, shortage: 0 }),
    ]);
    expect(res.unlinked).toEqual([
      { description: 'Laca', unit: 'gal', required: 1 },
    ]);
    expect(repo.committedCalls[0].exclude).toBeNull();
  });

  it('con OT usa plannedQty − consumido y excluye la propia OT del comprometido', async () => {
    const { repo, support } = withMaterials();
    repo.put(
      orderRecord({
        status: 'IN_PRODUCTION',
        workOrderId: 'wo1',
        workOrderCode: 'OT-1',
        lines: [orderLine({ quantity: 2 })],
      }),
    );
    repo.workOrderPlans.set('wo1', {
      lines: [
        {
          materialId: 'm1',
          description: 'Tablero',
          unit: 'plancha',
          plannedQty: 6,
        },
        { materialId: null, description: 'Flete', unit: 'serv', plannedQty: 1 },
      ],
      consumptions: [{ materialId: 'm1', quantity: 2 }],
    });
    const res = await new GetProduccionOrderMaterialRequirementsUseCase(
      support,
    ).execute('o1', SLUG);
    expect(res.source).toBe('WORK_ORDER');
    expect(res.materials).toEqual([
      expect.objectContaining({
        materialId: 'm1',
        required: 4,
        inStock: 3,
        committed: 2,
        shortage: 3,
      }),
    ]);
    expect(res.unlinked).toEqual([
      { description: 'Flete', unit: 'serv', required: 1 },
    ]);
    expect(repo.committedCalls[0].exclude).toBe('wo1');
  });

  it('purchase-suggestion agrupa por proveedor por defecto y deja «sin proveedor» sin OC', async () => {
    const { repo, support } = withMaterials();
    repo.materials.get('m2')!.currentStock = 0;
    repo.materials.set('m3', {
      id: 'm3',
      code: 'MAT-OTROS-0001',
      name: 'Tirador',
      unit: 'und',
      currentStock: 0,
      avgUnitCost: 12,
      lastPurchaseCost: null,
      defaultSupplier: null,
    });
    repo.furniture.get('cat1')!.bom.push({
      materialId: 'm3',
      materialName: 'Tirador',
      unit: 'und',
      quantity: 2,
      unitCost: 12,
    });
    repo.put(
      orderRecord({
        status: 'IN_PRODUCTION',
        workOrderId: null,
        lines: [orderLine({ quantity: 2 })],
      }),
    );
    const created: CreateProduccionPurchaseOrderPayload[] = [];
    const createPo = {
      execute: (
        _slug: string,
        payload: CreateProduccionPurchaseOrderPayload,
      ) => {
        created.push(payload);
        return Promise.resolve({
          id: `po${created.length}`,
          code: `OC-${YEAR}-MADERERA-000${created.length}`,
          supplierName: 'Maderera Lima',
          lines: payload.lines.map((l, i) => ({
            id: `pl${i}`,
            materialId: l.materialId,
            materialName: l.materialId,
            quantityOrdered: l.quantityOrdered,
            unitPrice: l.unitPrice,
          })),
        });
      },
    };
    const uc = new SuggestProduccionOrderPurchasesUseCase(
      support,
      new GetProduccionOrderMaterialRequirementsUseCase(support),
      createPo as never,
    );
    const res = await uc.execute('o1', SLUG);
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({
      supplierId: 's1',
      currency: 'PEN',
      workOrderId: null,
      lines: [
        { materialId: 'm1', quantityOrdered: 1, unitPrice: 360 },
        { materialId: 'm2', quantityOrdered: 8, unitPrice: 5 },
      ],
    });
    expect(res.created).toEqual([
      expect.objectContaining({
        purchaseOrderId: 'po1',
        code: `OC-${YEAR}-MADERERA-0001`,
        supplierName: 'Maderera Lima',
      }),
    ]);
    expect(res.withoutSupplier).toEqual([
      { materialId: 'm3', name: 'Tirador', shortage: 4 },
    ]);
  });
});

describe('Cancelar pedido', () => {
  it('con pagos netos y sin decisión → 409 requiresRefundDecision', async () => {
    const { repo, support } = setupOrders();
    repo.put(
      orderRecord({
        lines: [orderLine()],
        payments: [payment({ amount: 500 })],
      }),
    );
    const err = await rejectWith(
      new CancelProduccionOrderUseCase(support).execute('o1', SLUG, {}),
    );
    expect(err).toBeInstanceOf(ProduccionDecisionRequiredException);
    expect((err as ProduccionDecisionRequiredException).getStatus()).toBe(409);
    expect((err as ProduccionDecisionRequiredException).payload).toMatchObject({
      requiresRefundDecision: true,
      paid: 500,
      currency: 'PEN',
    });
    expect(repo.orders.get('o1')!.status).toBe('PENDING');
  });

  it('con decisión → CANCELLED, nota agregada y aviso de OT abierta', async () => {
    const { repo, support } = setupOrders();
    repo.put(
      orderRecord({
        status: 'IN_PRODUCTION',
        workOrderId: 'wo1',
        workOrderCode: 'OT-1',
        workOrderStatus: 'IN_PROGRESS',
        notes: 'Nota previa',
        lines: [orderLine()],
        payments: [payment({ amount: 500 })],
      }),
    );
    const res = await new CancelProduccionOrderUseCase(support).execute(
      'o1',
      SLUG,
      { refundDecision: 'KEEP_CREDIT', note: 'Usará el saldo en otro pedido' },
    );
    expect(res.order.status).toBe('CANCELLED');
    expect(res.workOrderStillOpen).toBe(true);
    expect(res.order.notes).toContain('Nota previa');
    expect(res.order.notes).toContain('Saldo a favor');
    expect(res.order.notes).toContain('Usará el saldo en otro pedido');
  });

  it('sin pagos cancela directo; entregado → 409', async () => {
    const { repo, support } = setupOrders();
    repo.put(orderRecord({ lines: [orderLine()] }));
    const uc = new CancelProduccionOrderUseCase(support);
    const res = await uc.execute('o1', SLUG, {});
    expect(res).toMatchObject({
      order: { status: 'CANCELLED' },
      workOrderStillOpen: false,
    });
    repo.put(orderRecord({ id: 'o2', status: 'DELIVERED' }));
    await expect(uc.execute('o2', SLUG, {})).rejects.toThrow(ConflictException);
  });
});

describe('Vista y listado', () => {
  it('detalle con entregado / pendiente por línea, balance y atraso', async () => {
    const { repo, support } = setupOrders();
    repo.put(
      orderRecord({
        status: 'READY',
        promisedDeliveryAt: '2020-01-01T00:00:00.000Z',
        lines: [orderLine({ id: 'ol1', quantity: 3 })],
        payments: [
          payment({ amount: 1000 }),
          payment({ id: 'p2', amount: 300, status: 'VOID' }),
        ],
        deliveryLines: [
          {
            deliveryId: 'd1',
            orderLineId: 'ol1',
            quantity: 1,
            status: 'DELIVERED',
          },
          {
            deliveryId: 'd2',
            orderLineId: 'ol1',
            quantity: 1,
            status: 'SCHEDULED',
          },
          {
            deliveryId: 'd3',
            orderLineId: 'ol1',
            quantity: 1,
            status: 'CANCELLED',
          },
        ],
      }),
    );
    const d = await new GetProduccionOrderByIdUseCase(support).execute(
      'o1',
      SLUG,
    );
    expect(d.isOverdue).toBe(true);
    expect(d.lines[0]).toMatchObject({
      deliveredQty: 1,
      scheduledQty: 1,
      pendingQty: 1,
    });
    expect(d.totals.total).toBe(3000);
    expect(d.balance).toEqual({
      paid: 1000,
      pending: 2000,
      paidPercent: 33.33,
    });
    expect(d.suggestedDeposit).toBe(1500);
    expect(d.fullyDelivered).toBe(false);
  });

  it('listado traduce overdue=true a overdueBefore (hoy Lima) y devuelve % cobrado', async () => {
    const { repo, support } = setupOrders();
    repo.put(
      orderRecord({
        lines: [orderLine()],
        payments: [payment({ amount: 500 })],
      }),
    );
    const res = await new ListProduccionOrdersUseCase(support).execute({
      applicationSlug: SLUG,
      page: 1,
      limit: 20,
      overdue: true,
      furnitureId: 'cat1',
      currency: 'PEN',
    });
    expect(repo.lastList).toMatchObject({
      overdueBefore: limaTodayIso(),
      furnitureId: 'cat1',
      currency: 'PEN',
    });
    expect(res.data[0]).toMatchObject({
      total: 2000,
      paid: 500,
      pending: 1500,
      paidPercent: 25,
    });
  });
});

describe('Generar OT', () => {
  it('excluye las líneas fromStock', async () => {
    const { repo, support } = setupOrders();
    repo.put(
      orderRecord({
        status: 'CONFIRMED',
        lines: [
          orderLine({ id: 'a' }),
          orderLine({ id: 'b', fromStock: true }),
        ],
      }),
    );
    const wo = new FakeWorkOrderRepo(repo);
    const res = await new CreateWorkOrderFromProduccionOrderUseCase(
      support,
      wo,
    ).execute('o1', SLUG);
    const created = wo.records.get(res.workOrderId!)!;
    expect(created.lines).toHaveLength(1);
    expect(created.lines[0].orderLineId).toBe('a');
    expect(res.status).toBe('IN_PRODUCTION');
  });
});

describe('Correcciones de revisión (ronda 1)', () => {
  it('(1) generar OT de un pedido PENDING → 409 «Confirma el pedido antes de generar la OT»', async () => {
    const { repo, support } = setupOrders();
    repo.put(orderRecord({ status: 'PENDING', lines: [orderLine()] }));
    const wo = {
      create: () => Promise.resolve({ id: 'wo1' }),
    } as unknown as ProduccionWorkOrderRepository;
    const uc = new CreateWorkOrderFromProduccionOrderUseCase(support, wo);
    const err = await rejectWith(uc.execute('o1', SLUG));
    expect(err).toBeInstanceOf(ConflictException);
    expect(err.message).toBe('Confirma el pedido antes de generar la OT');
    repo.orders.get('o1')!.status = 'READY';
    await expect(uc.execute('o1', SLUG)).rejects.toThrow(ConflictException);
  });

  it('(2) cambiar el mueble de una línea limpia est*, estimateBackfilled y actualUnitCost', async () => {
    const { repo, support } = setupOrders();
    repo.furniture.set('cat2', {
      ...repo.furniture.get('cat1')!,
      id: 'cat2',
      code: 'MUE-COMEDOR-0002',
      name: 'Mesa redonda',
    });
    repo.put(
      orderRecord({
        lines: [
          orderLine({
            estMaterialsUnitCost: 300,
            estLaborUnitCost: 100,
            estExtrasUnitCost: 0,
            estimatedUnitCost: 400,
            estimateBackfilled: true,
            actualUnitCost: 410,
          }),
        ],
      }),
    );
    const res = await new UpdateProduccionOrderLineUseCase(support).execute(
      'o1',
      'ol1',
      SLUG,
      { furnitureId: 'cat2' },
    );
    expect(res.lines[0]).toMatchObject({
      furnitureId: 'cat2',
      description: 'Mesa redonda',
      estMaterialsUnitCost: null,
      estLaborUnitCost: null,
      estExtrasUnitCost: null,
      estimatedUnitCost: null,
      estimateBackfilled: false,
      actualUnitCost: null,
    });
    // Cambiar solo la cantidad conserva los costos.
    repo.orders.get('o1')!.lines[0].estimatedUnitCost = 500;
    const qty = await new UpdateProduccionOrderLineUseCase(support).execute(
      'o1',
      'ol1',
      SLUG,
      { quantity: 3 },
    );
    expect(qty.lines[0].estimatedUnitCost).toBe(500);
  });

  it('(3) REFUND_RECORDED con cobro neto > 0 → 409; tras devolver todo cancela', async () => {
    const { repo, support } = setupOrders();
    repo.put(
      orderRecord({
        lines: [orderLine()],
        payments: [payment({ amount: 500 })],
      }),
    );
    const uc = new CancelProduccionOrderUseCase(support);
    const err = await rejectWith(
      uc.execute('o1', SLUG, { refundDecision: 'REFUND_RECORDED' }),
    );
    expect(err).toBeInstanceOf(ConflictException);
    expect(err.message).toBe('Registra la devolución antes de cancelar');
    expect(repo.orders.get('o1')!.status).toBe('PENDING');
    repo.orders
      .get('o1')!
      .payments.push(payment({ id: 'r1', kind: 'REFUND', amount: 500 }));
    const res = await uc.execute('o1', SLUG, {
      refundDecision: 'REFUND_RECORDED',
    });
    expect(res.order.status).toBe('CANCELLED');
  });

  it('(7) un REFUND no puede superar el cobro neto vigente → 400', async () => {
    const { repo, support } = setupOrders();
    repo.put(
      orderRecord({
        lines: [orderLine()],
        payments: [
          payment({ id: 'p1', amount: 500 }),
          payment({ id: 'p2', amount: 300, status: 'VOID' }),
        ],
      }),
    );
    const uc = new CreateProduccionOrderPaymentUseCase(support, storage);
    const err = await rejectWith(
      uc.execute('o1', SLUG, {
        kind: 'REFUND',
        amount: 500.01,
        currency: 'PEN',
      }),
    );
    expect(err).toBeInstanceOf(BadRequestException);
    expect(err.message).toContain('no puede superar lo cobrado (PEN 500.00)');
    const ok = await uc.execute('o1', SLUG, {
      kind: 'REFUND',
      amount: 500,
      currency: 'PEN',
    });
    expect(ok.balance.paid).toBe(0);
    await expect(
      uc.execute('o1', SLUG, { kind: 'REFUND', amount: 1, currency: 'PEN' }),
    ).rejects.toThrow(BadRequestException);
  });

  it('(8) PATCH con valores comerciales iguales en un pedido confirmado no da 409', async () => {
    const { repo, support } = setupOrders();
    repo.put(orderRecord({ status: 'CONFIRMED', discountAmount: 10 }));
    const uc = new UpdateProduccionOrderUseCase(support);
    const res = await uc.execute('o1', SLUG, {
      currency: 'PEN',
      discountAmount: 10,
      igvEnabled: false,
      depositPercent: 50,
      notes: 'Solo nota',
    });
    expect(res.notes).toBe('Solo nota');
    await expect(
      uc.execute('o1', SLUG, { discountAmount: 20 }),
    ).rejects.toThrow(ConflictException);
  });

  it('(9) el requerimiento carga los costeos en bloque (una llamada por pedido)', async () => {
    const { repo, support, costing } = setupOrders();
    repo.put(
      orderRecord({
        lines: [
          orderLine({ id: 'a' }),
          orderLine({ id: 'b', sortOrder: 1 }),
          orderLine({ id: 'c', sortOrder: 2 }),
        ],
      }),
    );
    const res = await new GetProduccionOrderMaterialRequirementsUseCase(
      support,
    ).execute('o1', SLUG);
    expect(costing.calls.many).toBe(1);
    expect(res.materials[0]).toMatchObject({ materialId: 'm1', required: 6 });
  });
});

describe('Correcciones de revisión final', () => {
  it('(B1) con un pago vigente no se puede cambiar la moneda del pedido → 409', async () => {
    const { repo, support } = setupOrders();
    repo.put(
      orderRecord({ lines: [orderLine()], payments: [payment({ id: 'p1' })] }),
    );
    const uc = new UpdateProduccionOrderUseCase(support);
    const err = await rejectWith(
      uc.execute('o1', SLUG, { currency: 'USD', exchangeRate: 3.75 }),
    );
    expect(err).toBeInstanceOf(ConflictException);
    expect(err.message).toBe(
      'No se puede cambiar la moneda: el pedido ya tiene pagos',
    );
    expect(repo.orders.get('o1')!.currency).toBe('PEN');
    // Reenviar la misma moneda no es un cambio.
    const same = await uc.execute('o1', SLUG, { currency: 'PEN', notes: 'x' });
    expect(same.notes).toBe('x');
  });

  it('(B1) con solo pagos anulados la moneda sí se puede cambiar', async () => {
    const { repo, support } = setupOrders();
    repo.put(
      orderRecord({
        lines: [orderLine()],
        payments: [payment({ id: 'p1', status: 'VOID' })],
      }),
    );
    const res = await new UpdateProduccionOrderUseCase(support).execute(
      'o1',
      SLUG,
      { currency: 'USD', exchangeRate: 3.75 },
    );
    expect(res).toMatchObject({ currency: 'USD', exchangeRate: 3.75 });
  });

  it('(B5) descuento de cabecera mayor que el subtotal de líneas → 400', async () => {
    const { repo, support } = setupOrders();
    // 2 × 1000 = 2000
    repo.put(orderRecord({ lines: [orderLine()] }));
    const uc = new UpdateProduccionOrderUseCase(support);
    const err = await rejectWith(
      uc.execute('o1', SLUG, { discountAmount: 2000.01 }),
    );
    expect(err).toBeInstanceOf(BadRequestException);
    expect(err.message).toBe(
      'El descuento no puede superar el subtotal de las líneas',
    );
    const ok = await uc.execute('o1', SLUG, { discountAmount: 2000 });
    expect(ok.discountAmount).toBe(2000);
    await expect(
      new CreateProduccionOrderUseCase(support).execute(SLUG, {
        clientId: 'c1',
        discountAmount: 10,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('(B6) el voucher del pago debe ser un archivo de Producción', async () => {
    const { repo, support } = setupOrders();
    repo.put(orderRecord({ lines: [orderLine()] }));
    const create = new CreateProduccionOrderPaymentUseCase(support, storage);
    const body = { kind: 'DEPOSIT' as const, amount: 100, currency: 'PEN' };
    for (const archivoId of ['a-otro', 'nada'])
      await expect(
        create.execute('o1', SLUG, { ...body, archivoId }),
      ).rejects.toThrow(new BadRequestException('Archivo no válido'));
    expect(repo.orders.get('o1')!.payments).toHaveLength(0);
    const res = await create.execute('o1', SLUG, {
      ...body,
      archivoId: 'v-prod',
    });
    const update = new UpdateProduccionOrderPaymentUseCase(support, storage);
    await expect(
      update.execute('o1', res.payment.id, SLUG, { archivoId: 'a-otro' }),
    ).rejects.toThrow(BadRequestException);
    const ok = await update.execute('o1', res.payment.id, SLUG, {
      archivoId: 'w-prod',
    });
    expect(ok.payment.archivoId).toBe('w-prod');
  });
});
