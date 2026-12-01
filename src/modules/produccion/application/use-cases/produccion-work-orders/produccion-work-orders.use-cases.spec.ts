import { BadRequestException, ConflictException } from '@nestjs/common';
import type { FileStoragePort } from '../../../../../shared/application/ports/file-storage.port';
import { CreateWorkOrderFromProduccionOrderUseCase } from '../produccion-sales/produccion-orders.use-cases';
import {
  orderLine,
  orderRecord,
  setupOrders,
  YEAR,
} from '../produccion-sales/produccion-sales.fakes-spec';
import { FakeWorkOrderRepo } from './produccion-work-orders.fakes-spec';
import { ProduccionWorkOrdersSupport } from './produccion-work-orders.support';
import {
  CancelProduccionWorkOrderUseCase,
  CloseProduccionWorkOrderUseCase,
  ConsumeProduccionWorkOrderMaterialsUseCase,
  CreateProduccionWorkOrderUseCase,
  GetProduccionWorkOrderByIdUseCase,
  GetProduccionWorkOrderCostSummaryUseCase,
  GetProduccionWorkOrderStatsUseCase,
  ListProduccionWorkOrdersUseCase,
  ProduccionWorkOrderExpensesUseCases,
  ProduccionWorkOrderLaborLogsUseCases,
  ProduccionWorkOrderMaterialLinesUseCases,
  ProposeProduccionWorkOrderConsumptionUseCase,
  ReturnProduccionWorkOrderMaterialsUseCase,
  StartProduccionWorkOrderUseCase,
  UpdateProduccionWorkOrderStageUseCase,
} from './produccion-work-orders.use-cases';

const SLUG = 'produccion';
const STAGES_PENDING = 'Completa todas las etapas antes de cerrar';

async function rejectWith(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    return e as Error;
  }
  throw new Error('se esperaba un error');
}

/** Archivos subidos por Producción: `a-prod`; cualquier otro id es ajeno (400). */
const storage = {
  findByIdWithMeta: (id: string) =>
    Promise.resolve(
      id.endsWith('prod')
        ? { id, module: 'produccion-work-orders' }
        : id === 'a-otro'
          ? { id, module: 'interiorismo-proyectos' }
          : null,
    ),
} as unknown as FileStoragePort;

function setup() {
  const base = setupOrders();
  const wo = new FakeWorkOrderRepo(base.repo);
  const s = new ProduccionWorkOrdersSupport(
    wo,
    base.config,
    base.costing,
    base.applications,
  );
  // Mueble cat1: tablero 1 plancha con 10 % de desperdicio → 1.1 por unidad.
  base.repo.furniture.get('cat1')!.bom = [
    {
      materialId: 'm1',
      materialName: 'Tablero',
      unit: 'plancha',
      quantity: 1,
      unitCost: 150,
      wastePercent: 10,
    },
    {
      materialId: null,
      materialName: 'Jaladores',
      unit: 'und',
      quantity: 4,
      unitCost: 5,
    },
  ];
  wo.materials.set('m1', {
    id: 'm1',
    code: 'MAT-TABLEROS-0001',
    name: 'Tablero',
    unit: 'plancha',
    currentStock: 10,
    avgUnitCost: 150,
  });
  wo.materials.set('m2', {
    id: 'm2',
    code: 'MAT-HERRAJES-0001',
    name: 'Bisagra',
    unit: 'und',
    currentStock: 1,
    avgUnitCost: 2.5,
  });
  wo.laborRates.set('r1', { id: 'r1', name: 'Carpintero', hourlyRate: 15 });
  const fromOrder = new CreateWorkOrderFromProduccionOrderUseCase(
    base.support,
    wo,
  );
  return {
    ...base,
    wo,
    s,
    fromOrder,
    get: new GetProduccionWorkOrderByIdUseCase(s),
    createStock: new CreateProduccionWorkOrderUseCase(s),
    start: new StartProduccionWorkOrderUseCase(s),
    stage: new UpdateProduccionWorkOrderStageUseCase(s),
    close: new CloseProduccionWorkOrderUseCase(s),
    cancel: new CancelProduccionWorkOrderUseCase(s),
    consume: new ConsumeProduccionWorkOrderMaterialsUseCase(s),
    returns: new ReturnProduccionWorkOrderMaterialsUseCase(s),
    propose: new ProposeProduccionWorkOrderConsumptionUseCase(s),
    lines: new ProduccionWorkOrderMaterialLinesUseCases(s),
    labor: new ProduccionWorkOrderLaborLogsUseCases(s),
    expenses: new ProduccionWorkOrderExpensesUseCases(s, storage),
    cost: new GetProduccionWorkOrderCostSummaryUseCase(s),
    list: new ListProduccionWorkOrdersUseCase(s),
    stats: new GetProduccionWorkOrderStatsUseCase(s),
  };
}

type Ctx = ReturnType<typeof setup>;

function confirmedOrder(ctx: Ctx) {
  ctx.repo.put(
    orderRecord({
      status: 'CONFIRMED',
      promisedDeliveryAt: '2026-12-15',
      lines: [
        orderLine({
          id: 'a',
          quantity: 2,
          estMaterialsUnitCost: 300,
          estLaborUnitCost: 100,
          estExtrasUnitCost: 20,
          estimatedUnitCost: 420,
        }),
        orderLine({ id: 'b', quantity: 1, fromStock: true }),
      ],
    }),
  );
}

async function orderWorkOrder(ctx: Ctx) {
  confirmedOrder(ctx);
  const order = await ctx.fromOrder.execute('o1', SLUG);
  return ctx.get.execute(order.workOrderId!, SLUG);
}

async function inProgress(ctx: Ctx) {
  const wo = await orderWorkOrder(ctx);
  await ctx.start.execute(wo.id, SLUG);
  return wo.id;
}

async function finishStages(ctx: Ctx, id: string) {
  const wo = await ctx.get.execute(id, SLUG);
  for (const st of wo.stages)
    await ctx.stage.execute(id, st.id, SLUG, { status: 'DONE' });
}

describe('OT desde pedido', () => {
  it('copia BOM × cantidad × desperdicio, toma estimados del pedido, excluye fromStock y hereda el número', async () => {
    const ctx = setup();
    const wo = await orderWorkOrder(ctx);
    expect(wo.code).toBe(`OT-${YEAR}-QUISPE-0001`);
    expect(wo).toMatchObject({
      kind: 'ORDER',
      status: 'PENDING',
      clientId: 'c1',
      orderId: 'o1',
      dueAt: '2026-12-15',
    });
    expect(wo.lines).toHaveLength(1);
    expect(wo.lines[0]).toMatchObject({ orderLineId: 'a', quantity: 2 });
    expect(
      wo.materialLines.map((l) => [l.materialId, l.plannedQty, l.estUnitCost]),
    ).toEqual([
      ['m1', 2.2, 150],
      [null, 8, 5],
    ]);
    expect(wo.materialLines[0].workOrderLineId).toBe(wo.lines[0].id);
    expect(wo.estimated).toEqual({
      materials: 600,
      labor: 200,
      extras: 40,
      total: 840,
    });
    expect(wo.stages.map((s) => s.stageKey)).toEqual([
      'planificacion',
      'corte',
      'ensamble',
      'acabados',
    ]);
    const order = ctx.repo.orders.get('o1')!;
    expect(order).toMatchObject({
      status: 'IN_PRODUCTION',
      workOrderId: wo.id,
    });
  });

  it('editar la BOM del mueble después no cambia la lista de materiales de la OT', async () => {
    const ctx = setup();
    const wo = await orderWorkOrder(ctx);
    ctx.repo.furniture.get('cat1')!.bom[0].quantity = 5;
    ctx.repo.furniture.get('cat1')!.bom.pop();
    const again = await ctx.get.execute(wo.id, SLUG);
    expect(again.materialLines.map((l) => l.plannedQty)).toEqual([2.2, 8]);
  });

  it('pedido no confirmado o con OT → 409', async () => {
    const ctx = setup();
    ctx.repo.put(orderRecord({ status: 'PENDING', lines: [orderLine()] }));
    expect(await rejectWith(ctx.fromOrder.execute('o1', SLUG))).toBeInstanceOf(
      ConflictException,
    );
    ctx.repo.orders.get('o1')!.status = 'CONFIRMED';
    await ctx.fromOrder.execute('o1', SLUG);
    expect(await rejectWith(ctx.fromOrder.execute('o1', SLUG))).toBeInstanceOf(
      ConflictException,
    );
  });
});

describe('OT de stock', () => {
  it('OT-<año>-STOCK-nnnn, materiales BOM × cantidad y estimado = costeo × cantidad', async () => {
    const ctx = setup();
    const wo = await ctx.createStock.execute(SLUG, {
      furnitureId: 'cat1',
      quantity: 3,
      priority: 'HIGH',
    });
    expect(wo.code).toBe(`OT-${YEAR}-STOCK-0001`);
    expect(wo).toMatchObject({
      kind: 'STOCK',
      clientId: null,
      priority: 'HIGH',
    });
    expect(wo.materialLines.map((l) => l.plannedQty)).toEqual([3.3, 12]);
    // Costeo unitario: 1.1×150 + 4×5 = 185 materiales; 130 MO; 20 extras.
    expect(wo.estimated).toEqual({
      materials: 555,
      labor: 390,
      extras: 60,
      total: 1005,
    });
  });

  it('ficha a medida o cantidad 0 → 400', async () => {
    const ctx = setup();
    ctx.repo.furniture.get('cat1')!.isCustom = true;
    await expect(
      ctx.createStock.execute(SLUG, { furnitureId: 'cat1', quantity: 1 }),
    ).rejects.toThrow(BadRequestException);
    ctx.repo.furniture.get('cat1')!.isCustom = false;
    await expect(
      ctx.createStock.execute(SLUG, { furnitureId: 'cat1', quantity: 0 }),
    ).rejects.toThrow(BadRequestException);
  });
});

describe('Materiales de la OT', () => {
  it('propuesta = planificado − consumido; disponible descuenta lo comprometido por otras OT', async () => {
    const ctx = setup();
    const id = await inProgress(ctx);
    // Otra OT abierta compromete 3.3 planchas.
    await ctx.createStock.execute(SLUG, { furnitureId: 'cat1', quantity: 3 });
    await ctx.consume.execute(id, SLUG, {
      items: [{ materialId: 'm1', quantity: 1 }],
    });
    const res = await ctx.propose.execute(id, SLUG);
    expect(res.lines[0]).toMatchObject({
      materialId: 'm1',
      plannedQty: 2.2,
      consumedQty: 1,
      proposedQty: 1.2,
      available: 5.7, // stock 9 − 3.3
      notConsumable: false,
    });
    expect(res.lines[1]).toMatchObject({
      materialId: null,
      proposedQty: 8,
      notConsumable: true,
    });
  });

  it('consumir valoriza al avgUnitCost, kardex OUT WORK_ORDER y advierte stock negativo; solo IN_PROGRESS', async () => {
    const ctx = setup();
    const wo = await orderWorkOrder(ctx);
    const err = await rejectWith(
      ctx.consume.execute(wo.id, SLUG, {
        items: [{ materialId: 'm1', quantity: 1 }],
      }),
    );
    expect(err).toBeInstanceOf(ConflictException);
    await ctx.start.execute(wo.id, SLUG);
    const res = await ctx.consume.execute(wo.id, SLUG, {
      items: [
        { materialLineId: wo.materialLines[0].id, quantity: 2 },
        { materialId: 'm2', quantity: 2 },
      ],
    });
    expect(
      res.consumptions.map((c) => [c.materialId, c.unitCost, c.totalCost]),
    ).toEqual([
      ['m1', 150, 300],
      ['m2', 2.5, 5],
    ]);
    expect(res.warnings).toEqual(['Stock insuficiente de Bisagra: queda -1']);
    expect(ctx.wo.movements[0]).toMatchObject({
      movementType: 'OUT',
      sourceType: 'WORK_ORDER',
      sourceId: wo.id,
      unitCost: 150,
      totalCost: 300,
    });
    // Línea sin material: no consumible.
    await expect(
      ctx.consume.execute(wo.id, SLUG, {
        items: [{ materialLineId: wo.materialLines[1].id, quantity: 1 }],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('CRUD de líneas: PATCH no baja de lo consumido; quitar con consumos → 409; cerrada → 409', async () => {
    const ctx = setup();
    const id = await inProgress(ctx);
    const wo = await ctx.get.execute(id, SLUG);
    const added = await ctx.lines.add(id, SLUG, {
      materialId: 'm2',
      plannedQty: 6,
    });
    expect(added.materialLines[2]).toMatchObject({
      materialId: 'm2',
      description: 'Bisagra',
      unit: 'und',
      plannedQty: 6,
      estUnitCost: 2.5,
    });
    await ctx.consume.execute(id, SLUG, {
      items: [{ materialId: 'm1', quantity: 2 }],
    });
    await expect(
      ctx.lines.update(id, wo.materialLines[0].id, SLUG, { plannedQty: 1.5 }),
    ).rejects.toThrow(BadRequestException);
    const ok = await ctx.lines.update(id, wo.materialLines[0].id, SLUG, {
      plannedQty: 2,
    });
    expect(ok.materialLines[0]).toMatchObject({
      plannedQty: 2,
      consumedQty: 2,
    });
    expect(
      await rejectWith(ctx.lines.delete(id, wo.materialLines[0].id, SLUG)),
    ).toBeInstanceOf(ConflictException);
    await ctx.lines.delete(id, added.materialLines[2].id, SLUG);
    await expect(ctx.lines.add(id, SLUG, { plannedQty: 1 })).rejects.toThrow(
      BadRequestException,
    );
    ctx.wo.records.get(id)!.status = 'COMPLETED';
    expect(
      await rejectWith(
        ctx.lines.add(id, SLUG, { materialId: 'm2', plannedQty: 1 }),
      ),
    ).toBeInstanceOf(ConflictException);
  });

  it('devolver: al costo promedio de los consumos, no más de lo neto consumido; neto en costos; permitido en CANCELLED', async () => {
    const ctx = setup();
    const id = await inProgress(ctx);
    await ctx.consume.execute(id, SLUG, {
      items: [{ materialId: 'm1', quantity: 2 }],
    });
    ctx.wo.materials.get('m1')!.avgUnitCost = 170;
    await ctx.consume.execute(id, SLUG, {
      items: [{ materialId: 'm1', quantity: 2 }],
    });
    await expect(
      ctx.returns.execute(id, SLUG, {
        items: [{ materialId: 'm1', quantity: 5 }],
      }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      ctx.returns.execute(id, SLUG, {
        items: [{ materialId: 'm2', quantity: 1 }],
      }),
    ).rejects.toThrow(BadRequestException);
    const res = await ctx.returns.execute(id, SLUG, {
      items: [{ materialId: 'm1', quantity: 1 }],
    });
    expect(res.returns[0]).toMatchObject({
      kind: 'RETURN',
      quantity: -1,
      unitCost: 160,
      totalCost: -160,
    });
    expect(ctx.wo.movements.at(-1)).toMatchObject({
      movementType: 'IN',
      sourceType: 'RETURN',
      unitCost: 160,
    });
    const cost = await ctx.cost.execute(id, SLUG);
    expect(cost.actual.materials).toBe(480); // 300 + 340 − 160
    const cancelled = await ctx.cancel.execute(id, SLUG);
    expect(cancelled.hasConsumptions).toBe(true);
    await ctx.returns.execute(id, SLUG, {
      items: [{ materialId: 'm1', quantity: 3 }],
    });
    const after = await ctx.get.execute(id, SLUG);
    expect(after.hasConsumptions).toBe(false);
    expect(after.materialLines[0].consumedQty).toBe(0);
  });
});

describe('Horas y gastos', () => {
  it('solo en IN_PROGRESS (409); tarifa por defecto de la tarifa elegida; sin tarifa → 400', async () => {
    const ctx = setup();
    const wo = await orderWorkOrder(ctx);
    const log = {
      workerName: 'Luis',
      workedAt: '2026-11-24',
      hours: 4,
      laborRateId: 'r1',
    };
    expect(await rejectWith(ctx.labor.add(wo.id, SLUG, log))).toBeInstanceOf(
      ConflictException,
    );
    expect(
      await rejectWith(
        ctx.expenses.add(wo.id, SLUG, {
          description: 'Flete',
          amount: 50,
          currency: 'PEN',
          incurredAt: '2026-11-24',
        }),
      ),
    ).toBeInstanceOf(ConflictException);
    await ctx.start.execute(wo.id, SLUG);
    const res = await ctx.labor.add(wo.id, SLUG, {
      ...log,
      stageId: wo.stages[1].id,
    });
    expect(res.laborLogs[0]).toMatchObject({
      hourlyRate: 15,
      total: 60,
      stageLabel: 'Corte',
    });
    await expect(
      ctx.labor.add(wo.id, SLUG, { workerName: 'Ana', hours: 2 }),
    ).rejects.toThrow(BadRequestException);
    const upd = await ctx.labor.update(wo.id, res.laborLogs[0].id, SLUG, {
      hours: 5,
    });
    expect(upd.laborLogs[0].total).toBe(75);
    await ctx.cancel.execute(wo.id, SLUG);
    expect(
      await rejectWith(ctx.labor.delete(wo.id, res.laborLogs[0].id, SLUG)),
    ).toBeInstanceOf(ConflictException);
  });

  it('gasto en USD sin tipo de cambio → 400; con TC se convierte a base', async () => {
    const ctx = setup();
    const id = await inProgress(ctx);
    await expect(
      ctx.expenses.add(id, SLUG, {
        description: 'Vidrio templado',
        amount: 100,
        currency: 'USD',
        incurredAt: '2026-11-24',
      }),
    ).rejects.toThrow('Indica el tipo de cambio del gasto');
    const res = await ctx.expenses.add(id, SLUG, {
      description: 'Vidrio templado',
      amount: 100,
      currency: 'USD',
      exchangeRate: 3.75,
      incurredAt: '2026-11-24',
    });
    expect(res.expenses[0]).toMatchObject({
      amountBase: 375,
      exchangeRate: 3.75,
    });
    const pen = await ctx.expenses.add(id, SLUG, {
      description: 'Flete',
      amount: 30,
      currency: 'PEN',
      exchangeRate: 9,
      incurredAt: '2026-11-24',
    });
    expect(pen.expenses[1].exchangeRate).toBeNull();
  });
});

describe('Costos, cierre y cancelación', () => {
  it('cost-summary = computeWorkOrderCost (estimado vs real y desviación por rubro)', async () => {
    const ctx = setup();
    const id = await inProgress(ctx);
    await ctx.consume.execute(id, SLUG, {
      items: [{ materialId: 'm1', quantity: 2.5 }],
    });
    await ctx.labor.add(id, SLUG, {
      workerName: 'Luis',
      workedAt: '2026-11-24',
      hours: 7,
      hourlyRate: 15,
    });
    await ctx.expenses.add(id, SLUG, {
      description: 'Tapicería',
      amount: 10,
      currency: 'USD',
      exchangeRate: 3.75,
      incurredAt: '2026-11-24',
    });
    const sum = await ctx.cost.execute(id, SLUG);
    expect(sum).toEqual({
      baseCurrency: 'PEN',
      estimated: { materials: 600, labor: 200, extras: 40, total: 840 },
      actual: { materials: 375, labor: 105, extras: 37.5, total: 517.5 },
      deviation: { materials: -225, labor: -95, extras: -2.5, total: -322.5 },
      deviationPercent: -38.39,
      counts: { consumptions: 1, laborLogs: 1, expenses: 1 },
    });
  });

  it('avance por etapas; cerrar con etapas pendientes → 409; cerrar pasa el pedido a READY', async () => {
    const ctx = setup();
    const id = await inProgress(ctx);
    const wo = await ctx.get.execute(id, SLUG);
    expect(wo.stages[0].status).toBe('IN_PROGRESS');
    const err = await rejectWith(ctx.close.execute(id, SLUG));
    expect(err).toBeInstanceOf(ConflictException);
    expect(err.message).toBe(STAGES_PENDING);
    const s1 = await ctx.stage.execute(id, wo.stages[0].id, SLUG, {
      status: 'DONE',
    });
    expect(s1).toMatchObject({ progressPercent: 25, currentStageKey: 'corte' });
    expect(s1.stages[1].status).toBe('IN_PROGRESS');
    await finishStages(ctx, id);
    const res = await ctx.close.execute(id, SLUG);
    expect(res.workOrder.status).toBe('COMPLETED');
    expect(res.workOrder.closedAt).not.toBeNull();
    expect(res.costSummary.estimated.total).toBe(840);
    expect(ctx.repo.orders.get('o1')!.status).toBe('READY');
  });

  it('cerrar OT de stock suma a finishedStockQty y recalcula finishedStockAvgCost con el costo real', async () => {
    const ctx = setup();
    const wo = await ctx.createStock.execute(SLUG, {
      furnitureId: 'cat1',
      quantity: 2,
    });
    await ctx.start.execute(wo.id, SLUG);
    await ctx.consume.execute(wo.id, SLUG, {
      items: [{ materialId: 'm1', quantity: 4 }],
    }); // 600
    await ctx.labor.add(wo.id, SLUG, {
      workerName: 'Luis',
      workedAt: '2026-11-24',
      hours: 20,
      hourlyRate: 20,
    }); // 400
    await finishStages(ctx, wo.id);
    const res = await ctx.close.execute(wo.id, SLUG);
    // 3 en stock a 420 + 2 a 500 (1000/2) → 5 a 452.
    expect(res.finishedStock).toEqual({
      furnitureId: 'cat1',
      producedQty: 2,
      qtyAfter: 5,
      avgCostAfter: 452,
      unitActualCost: 500,
    });
    expect(ctx.repo.furniture.get('cat1')).toMatchObject({
      finishedStockQty: 5,
      finishedStockAvgCost: 452,
    });
  });

  it('cancelar → hasConsumptions, pedido vuelve a CONFIRMED sin OT y la nueva OT lleva -B', async () => {
    const ctx = setup();
    const id = await inProgress(ctx);
    await ctx.consume.execute(id, SLUG, {
      items: [{ materialId: 'm1', quantity: 1 }],
    });
    const res = await ctx.cancel.execute(id, SLUG);
    expect(res.hasConsumptions).toBe(true);
    expect(res.workOrder.status).toBe('CANCELLED');
    expect(ctx.repo.orders.get('o1')).toMatchObject({
      status: 'CONFIRMED',
      workOrderId: null,
    });
    const order = await ctx.fromOrder.execute('o1', SLUG);
    expect(
      order.workOrderCode ?? ctx.wo.records.get(order.workOrderId!)!.code,
    ).toBe(`OT-${YEAR}-QUISPE-0001-B`);
    expect(ctx.wo.records.get(order.workOrderId!)!.code).toBe(
      `OT-${YEAR}-QUISPE-0001-B`,
    );
    // Cancelar sin consumos.
    const again = await ctx.cancel.execute(order.workOrderId!, SLUG);
    expect(again.hasConsumptions).toBe(false);
  });
});

describe('Listado y KPIs', () => {
  it('filas con atraso y totales estimado / real / desviación; KPIs', async () => {
    const ctx = setup();
    const id = await inProgress(ctx);
    ctx.wo.records.get(id)!.dueAt = '2020-01-01';
    await ctx.consume.execute(id, SLUG, {
      items: [{ materialId: 'm1', quantity: 1 }],
    });
    await ctx.createStock.execute(SLUG, { furnitureId: 'cat1', quantity: 1 });
    const res = await ctx.list.execute({
      applicationSlug: SLUG,
      page: 1,
      limit: 20,
      overdue: true,
      statuses: ['PENDING', 'IN_PROGRESS'],
    });
    expect(ctx.wo.lastList?.overdueBefore).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const row = res.data.find((r) => r.id === id)!;
    expect(row).toMatchObject({
      isOverdue: true,
      estimatedTotal: 840,
      actualTotal: 150,
      deviationTotal: -690,
      furnitureSummary: 'Mesa comedor ×2',
      orderCode: `PED-${YEAR}-QUISPE-0001`,
    });
    const stats = await ctx.stats.execute(SLUG);
    expect(stats).toMatchObject({
      active: 2,
      overdue: 1,
      completedThisMonth: 0,
    });
    expect(
      stats.byStage.find((b) => b.stageKey === 'planificacion')?.count,
    ).toBe(1);
  });
});

describe('Correcciones de revisión (ronda 1)', () => {
  it('el repositorio revalida en la transacción: bajar de lo consumido → 400, quitar con consumos → 409', async () => {
    const ctx = setup();
    const id = await inProgress(ctx);
    const lineId = (await ctx.get.execute(id, SLUG)).materialLines[0].id;
    await ctx.consume.execute(id, SLUG, {
      items: [{ materialId: 'm1', quantity: 2 }],
    });
    // Llamadas directas al repositorio (como si el consumo hubiera entrado tras la lectura del caso de uso).
    await expect(
      (async () => ctx.wo.updateMaterialLine(id, lineId, { plannedQty: 1 }))(),
    ).rejects.toThrow(BadRequestException);
    await expect(
      (async () => ctx.wo.deleteMaterialLine(id, lineId))(),
    ).rejects.toThrow(ConflictException);
  });

  it('el avance lo calcula el repositorio con las etapas guardadas', async () => {
    const ctx = setup();
    const id = await inProgress(ctx);
    const wo = await ctx.get.execute(id, SLUG);
    await ctx.wo.updateStages(id, [
      { id: wo.stages[0].id, status: 'DONE' },
      { id: wo.stages[1].id, status: 'DONE' },
    ]);
    expect(await ctx.get.execute(id, SLUG)).toMatchObject({
      progressPercent: 50,
      currentStageKey: 'ensamble',
    });
  });

  it('cerrar una OT de pedido con producedQty → 400', async () => {
    const ctx = setup();
    const id = await inProgress(ctx);
    await finishStages(ctx, id);
    await expect(
      ctx.close.execute(id, SLUG, { producedQty: 1 }),
    ).rejects.toThrow(BadRequestException);
    expect((await ctx.close.execute(id, SLUG)).workOrder.status).toBe(
      'COMPLETED',
    );
  });

  it('las horas se guardan con 2 decimales', async () => {
    const ctx = setup();
    const id = await inProgress(ctx);
    const res = await ctx.labor.add(id, SLUG, {
      workerName: 'Luis',
      workedAt: '2026-11-24',
      hours: 1.234,
      hourlyRate: 10,
    });
    expect(res.laborLogs[0]).toMatchObject({ hours: 1.23, total: 12.3 });
    await expect(
      ctx.labor.add(id, SLUG, {
        workerName: 'Luis',
        workedAt: '2026-11-24',
        hours: 0.001,
        hourlyRate: 10,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('KPIs: un error de configuración se propaga (no se oculta)', async () => {
    const ctx = setup();
    (
      ctx.config as unknown as { listProductionStages: () => Promise<never> }
    ).listProductionStages = () => Promise.reject(new Error('config rota'));
    await expect(ctx.stats.execute(SLUG)).rejects.toThrow('config rota');
  });
});

describe('Correcciones de revisión final', () => {
  it('(B7) cerrar una OT de stock legada con más de un mueble → 400', async () => {
    const ctx = setup();
    const wo = await ctx.createStock.execute(SLUG, {
      furnitureId: 'cat1',
      quantity: 2,
    });
    await ctx.start.execute(wo.id, SLUG);
    await finishStages(ctx, wo.id);
    const rec = ctx.wo.records.get(wo.id)!;
    rec.lines = [...rec.lines, { ...rec.lines[0], id: 'legacy-2' }];
    const err = await rejectWith(ctx.close.execute(wo.id, SLUG));
    expect(err).toBeInstanceOf(BadRequestException);
    expect(err.message).toBe('La OT de stock debe tener un solo mueble');
    rec.lines = [];
    await expect(ctx.close.execute(wo.id, SLUG)).rejects.toThrow(
      'La OT de stock debe tener un solo mueble',
    );
  });

  it('(B6) el comprobante del gasto debe ser un archivo de Producción', async () => {
    const ctx = setup();
    const id = await inProgress(ctx);
    const base = {
      description: 'Flete',
      amount: 50,
      incurredAt: '2026-11-24',
    };
    for (const archivoId of ['a-otro', 'inexistente'])
      await expect(
        ctx.expenses.add(id, SLUG, { ...base, archivoId }),
      ).rejects.toThrow(new BadRequestException('Archivo no válido'));
    const res = await ctx.expenses.add(id, SLUG, {
      ...base,
      archivoId: 'a-prod',
    });
    const expId = res.expenses[0].id;
    await expect(
      ctx.expenses.update(id, expId, SLUG, { archivoId: 'a-otro' }),
    ).rejects.toThrow(BadRequestException);
    const upd = await ctx.expenses.update(id, expId, SLUG, {
      archivoId: 'b-prod',
    });
    expect(upd.expenses[0]).toMatchObject({ archivoId: 'b-prod' });
  });
});
