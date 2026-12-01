import { PRODUCCION_APPLICATION_SLUG, seedPrueba } from '../data';
import {
  PRODUCCION_DEMO_FURNITURE,
  SAMPLE_PRODUCCION_CORPORATE_CLIENT,
} from '../data/sample-produccion';
import type { SeedDb } from '../types';
import { PRODUCCION_DEFAULT_PRODUCTION_STAGES } from '../../../src/modules/produccion/domain/constants/produccion-config.defaults';
import { computeWorkOrderCost } from '../../../src/modules/produccion/domain/costing/work-order-cost.calculator';
import { nextWeightedAverage } from '../../../src/modules/produccion/domain/inventory/inventory-valuation';
import { planStockMovement } from '../../../src/modules/produccion/domain/inventory/stock-ledger';
import {
  buildWorkOrderMaterialLines,
  workOrderCodeFromOrderCode,
} from '../../../src/modules/produccion/domain/work-orders/work-order-rules';
import {
  buildFurnitureCatalogCode,
  buildProduccionCode,
  clientCodeParty,
} from '../../../src/modules/produccion/domain/utils/produccion-code.util';
import {
  round2,
  round4,
} from '../../../src/modules/produccion/domain/utils/round';
import { createScriptLogger } from '../../../src/shared/infrastructure/logging/script-logger';
import {
  bumpNumberingSeries,
  daysFromNow,
  demoYear,
  estimateFurniture,
  loadDemoSettings,
  toNumber,
  type DemoSettings,
} from './demo-produccion-helpers';
const logger = createScriptLogger('Script:demo-produccion-work-orders');

type StageRow = { stageKey: string; label: string; sortOrder: number };

async function loadStages(prisma: SeedDb, appId: string): Promise<StageRow[]> {
  const rows = await prisma.produccionProductionStageConfig.findMany({
    where: { applicationId: appId, isActive: true },
    orderBy: { sortOrder: 'asc' },
  });
  return rows.length
    ? rows
    : (PRODUCCION_DEFAULT_PRODUCTION_STAGES as unknown as StageRow[]);
}

/** Salida de almacén por consumo de OT: no recalcula el promedio y deja el kardex coherente. */
async function consumeMaterial(
  prisma: SeedDb,
  wo: { id: string; code: string },
  materialId: string,
  quantity: number,
  notes: string,
  consumedAt: Date,
): Promise<void> {
  const mat = await prisma.produccionMaterial.findUnique({
    where: { id: materialId },
  });
  const plan = planStockMovement({
    currentStock: toNumber(mat.currentStock),
    avgUnitCost: toNumber(mat.avgUnitCost),
    type: 'OUT',
    quantity,
    materialLabel: mat.name,
  });
  await prisma.produccionMaterial.update({
    where: { id: materialId },
    data: { currentStock: plan.stockAfter },
  });
  const movement = await prisma.produccionStockMovement.create({
    data: {
      materialId,
      movementType: 'OUT',
      quantity: plan.movementQty,
      balanceAfter: plan.stockAfter,
      unitCost: plan.unitCost,
      totalCost: plan.totalCost,
      sourceType: 'WORK_ORDER',
      sourceId: wo.id,
      reference: wo.code,
      notes,
    },
  });
  await prisma.produccionWorkOrderMaterialConsumption.create({
    data: {
      workOrderId: wo.id,
      materialId,
      quantity: plan.movementQty,
      unitCost: plan.unitCost,
      stockMovementId: movement.id,
      consumedAt,
      notes,
    },
  });
}

type PlannedLine = {
  materialId: string | null;
  plannedQty: number;
  lineId: string;
};

/** Copia la BOM de cada línea de OT a la lista de materiales propia de la OT. */
async function createMaterialLines(
  prisma: SeedDb,
  appId: string,
  settings: DemoSettings,
  wo: { id: string },
  lines: {
    id: string;
    furnitureId: string;
    quantity: unknown;
  }[],
): Promise<PlannedLine[]> {
  const input: Parameters<typeof buildWorkOrderMaterialLines>[0] = [];
  for (const l of lines) {
    const est = await estimateFurniture(prisma, appId, l.furnitureId, settings);
    input.push({
      lineKey: l.id,
      quantity: Number(l.quantity),
      bom: est.bom,
    });
  }
  const plan = buildWorkOrderMaterialLines(input);
  const out: PlannedLine[] = [];
  for (const m of plan) {
    await prisma.produccionWorkOrderMaterialLine.create({
      data: {
        workOrderId: wo.id,
        workOrderLineId: m.lineKey,
        materialId: m.materialId,
        description: m.description,
        unit: m.unit,
        plannedQty: m.plannedQty,
        estUnitCost: m.estUnitCost,
        sortOrder: m.sortOrder,
      },
    });
    out.push({
      materialId: m.materialId,
      plannedQty: m.plannedQty,
      lineId: m.lineKey,
    });
  }
  return out;
}

/**
 * Órdenes de trabajo demo:
 *  - OT de stock COMPLETED (escritorios) que deja producto terminado en el catálogo.
 *  - OT del pedido mixto IN_PROGRESS (`OT-<año>-<CLIENTE>-nnnn`, hereda el número del pedido)
 *    con lista de materiales copiada, consumos (kardex WORK_ORDER), horas y un gasto extra.
 */
export async function seedProduccionWorkOrders(
  prisma: SeedDb,
  appIdBySlug: Record<string, string>,
): Promise<void> {
  const appId = appIdBySlug[PRODUCCION_APPLICATION_SLUG];
  if (!appId) {
    logger.info(
      { event: 'seed.progress' },
      '\n⚠️  produccion app not found — skipping work orders seed',
    );
    return;
  }
  const settings = await loadDemoSettings(prisma, appId);
  const stages = await loadStages(prisma, appId);
  const year = demoYear();

  await seedStockWorkOrder(prisma, appId, settings, stages, year);
  await seedOrderWorkOrder(prisma, appId, settings, stages, year);
  await bumpNumberingSeries(prisma, appId, 'WORK_ORDER', 1);
  logger.info({ event: 'seed.progress' }, '\n🔧 OT demo listas');
}

async function seedStockWorkOrder(
  prisma: SeedDb,
  appId: string,
  settings: DemoSettings,
  stages: StageRow[],
  year: number,
): Promise<void> {
  const code = buildProduccionCode({
    prefix: 'OT',
    year,
    party: 'STOCK',
    seq: 1,
  });
  if (
    (await prisma.produccionWorkOrder.count({
      where: { applicationId: appId, code },
    })) > 0
  )
    return;

  const def = PRODUCCION_DEMO_FURNITURE[2];
  const escritorio = await prisma.produccionFurniture.findUnique({
    where: {
      applicationId_code: {
        applicationId: appId,
        code: buildFurnitureCatalogCode(def.category, def.seq),
      },
    },
  });
  if (!escritorio) return;

  const qty = 2;
  const est = await estimateFurniture(prisma, appId, escritorio.id, settings);
  const started = daysFromNow(-14);
  const done = daysFromNow(-3);

  const wo = await prisma.produccionWorkOrder.create({
    data: {
      applicationId: appId,
      code,
      kind: 'STOCK',
      status: 'COMPLETED',
      priority: 'NORMAL',
      currentStageKey: stages[stages.length - 1].stageKey,
      progressPercent: 100,
      assignedTo: seedPrueba('Equipo taller'),
      startedAt: started,
      completedAt: done,
      closedAt: done,
      dueAt: done,
      notes: 'Escritorios para stock de producto terminado',
      estimatedMaterialsCost: round2(est.breakdown.materials * qty),
      estimatedLaborCost: round2(est.breakdown.labor * qty),
      estimatedExtrasCost: round2(est.breakdown.extras * qty),
      lines: {
        create: [
          {
            furnitureId: escritorio.id,
            description: escritorio.name,
            quantity: qty,
            producedQty: qty,
          },
        ],
      },
      stages: {
        create: stages.map((s) => ({
          stageKey: s.stageKey,
          label: s.label,
          sortOrder: s.sortOrder,
          status: 'DONE',
          startedAt: started,
          completedAt: done,
        })),
      },
    },
    include: { lines: true, stages: true },
  });

  const planned = await createMaterialLines(
    prisma,
    appId,
    settings,
    wo,
    wo.lines.map((l: { id: string }) => ({
      id: l.id,
      furnitureId: escritorio.id,
      quantity: qty,
    })),
  );
  for (const p of planned) {
    if (!p.materialId) continue;
    await consumeMaterial(
      prisma,
      wo,
      p.materialId,
      p.plannedQty,
      'Consumo OT de stock',
      daysFromNow(-10),
    );
  }

  const logs = await prisma.produccionFurnitureLaborEntry.findMany({
    where: { furnitureId: escritorio.id },
  });
  for (const l of logs) {
    await prisma.produccionWorkOrderLaborLog.create({
      data: {
        workOrderId: wo.id,
        stageId: wo.stages[0]?.id ?? null,
        laborRateId: l.laborRateId,
        workerName: seedPrueba('Equipo taller'),
        workedAt: daysFromNow(-8),
        hours: round2(toNumber(l.hours) * qty),
        hourlyRate: l.hourlyRate,
        notes: l.description,
      },
    });
  }

  // Costo real → entra al stock terminado con promedio ponderado.
  const consumptions =
    await prisma.produccionWorkOrderMaterialConsumption.findMany({
      where: { workOrderId: wo.id },
    });
  const laborLogs = await prisma.produccionWorkOrderLaborLog.findMany({
    where: { workOrderId: wo.id },
  });
  const cost = computeWorkOrderCost({
    estimated: {
      materials: round2(est.breakdown.materials * qty),
      labor: round2(est.breakdown.labor * qty),
      extras: round2(est.breakdown.extras * qty),
      total: round2(est.breakdown.total * qty),
    },
    consumptions: consumptions.map((c: Record<string, unknown>) => ({
      quantity: toNumber(c.quantity),
      unitCost: toNumber(c.unitCost),
    })),
    laborLogs: laborLogs.map((l: Record<string, unknown>) => ({
      hours: toNumber(l.hours),
      hourlyRate: toNumber(l.hourlyRate),
    })),
    expenses: [],
  });
  const unitActual = round4(cost.actual.total / qty);
  const fresh = await prisma.produccionFurniture.findUnique({
    where: { id: escritorio.id },
  });
  await prisma.produccionFurniture.update({
    where: { id: escritorio.id },
    data: {
      finishedStockQty: round4(toNumber(fresh.finishedStockQty) + qty),
      finishedStockAvgCost: nextWeightedAverage(
        toNumber(fresh.finishedStockQty),
        toNumber(fresh.finishedStockAvgCost),
        qty,
        unitActual,
      ),
    },
  });
}

async function seedOrderWorkOrder(
  prisma: SeedDb,
  appId: string,
  settings: DemoSettings,
  stages: StageRow[],
  year: number,
): Promise<void> {
  const client = await prisma.client.findFirst({
    where: {
      applicationId: appId,
      documentNumber: SAMPLE_PRODUCCION_CORPORATE_CLIENT.documentNumber,
    },
  });
  if (!client) return;
  const orderCode = buildProduccionCode({
    prefix: 'PED',
    year,
    party: clientCodeParty(client),
    seq: 1,
  });
  const order = await prisma.produccionOrder.findFirst({
    where: { applicationId: appId, code: orderCode },
    include: { lines: { orderBy: { sortOrder: 'asc' } } },
  });
  if (!order || order.workOrderId) return;

  const code = workOrderCodeFromOrderCode(order.code, 'PED', 'OT');
  if (
    (await prisma.produccionWorkOrder.count({
      where: { applicationId: appId, code },
    })) > 0
  )
    return;

  let estMat = 0;
  let estLab = 0;
  let estExt = 0;
  for (const l of order.lines) {
    const q = toNumber(l.quantity);
    estMat += q * toNumber(l.estMaterialsUnitCost);
    estLab += q * toNumber(l.estLaborUnitCost);
    estExt += q * toNumber(l.estExtrasUnitCost);
  }

  const started = daysFromNow(-4);
  const stageStatus = (i: number) =>
    i < 2 ? 'DONE' : i === 2 ? 'IN_PROGRESS' : 'PENDING';
  const wo = await prisma.produccionWorkOrder.create({
    data: {
      applicationId: appId,
      code,
      kind: 'ORDER',
      clientId: client.id,
      status: 'IN_PROGRESS',
      priority: 'HIGH',
      currentStageKey: stages[Math.min(2, stages.length - 1)].stageKey,
      progressPercent: 50,
      assignedTo: seedPrueba('María López'),
      startedAt: started,
      dueAt: order.promisedDeliveryAt,
      notes: `Generada desde pedido ${order.code}`,
      estimatedMaterialsCost: round2(estMat),
      estimatedLaborCost: round2(estLab),
      estimatedExtrasCost: round2(estExt),
      lines: {
        create: order.lines.map(
          (l: {
            id: string;
            furnitureId: string;
            description: string;
            quantity: unknown;
          }) => ({
            orderLineId: l.id,
            furnitureId: l.furnitureId,
            description: l.description,
            quantity: l.quantity,
          }),
        ),
      },
      stages: {
        create: stages.map((s, i) => ({
          stageKey: s.stageKey,
          label: s.label,
          sortOrder: s.sortOrder,
          status: stageStatus(i),
          startedAt: i <= 2 ? daysFromNow(-4 + i) : null,
          completedAt: i < 2 ? daysFromNow(-3 + i) : null,
          assignee: i === 2 ? seedPrueba('Ensamblador') : null,
        })),
      },
    },
    include: { lines: true, stages: true },
  });
  await prisma.produccionOrder.update({
    where: { id: order.id },
    data: { workOrderId: wo.id, status: 'IN_PRODUCTION' },
  });

  const planned = await createMaterialLines(
    prisma,
    appId,
    settings,
    wo,
    wo.lines.map(
      (l: { id: string; furnitureId: string; quantity: unknown }) => ({
        id: l.id,
        furnitureId: l.furnitureId,
        quantity: l.quantity,
      }),
    ),
  );

  // Consumos parciales (60%) de lo que ya se cortó y ensambló; acabados aún no.
  for (const p of planned) {
    if (!p.materialId) continue;
    const mat = await prisma.produccionMaterial.findUnique({
      where: { id: p.materialId },
    });
    if (mat.category === 'acabados') continue;
    await consumeMaterial(
      prisma,
      wo,
      p.materialId,
      round4(p.plannedQty * 0.6),
      'Consumo parcial en corte y ensamble',
      daysFromNow(-2),
    );
  }

  const rates = await prisma.produccionLaborRate.findMany({
    where: { applicationId: appId },
  });
  const rateOf = (name: string) =>
    rates.find((r: { name: string }) => r.name === seedPrueba(name));
  const stageId = (key: string) =>
    wo.stages.find((s: { stageKey: string }) => s.stageKey === key)?.id ?? null;
  const logs: [string, string, string, number, number][] = [
    ['Operario corte', 'Carlos Quispe', 'corte', 8, -3],
    ['Ensamblador', 'Pedro Huamán', 'ensamble', 6, -2],
    ['Ensamblador', 'Pedro Huamán', 'ensamble', 5, -1],
  ];
  for (const [rate, worker, stage, hours, offset] of logs) {
    const r = rateOf(rate);
    await prisma.produccionWorkOrderLaborLog.create({
      data: {
        workOrderId: wo.id,
        stageId: stageId(stage),
        laborRateId: r?.id ?? null,
        workerName: seedPrueba(worker),
        workedAt: daysFromNow(offset),
        hours,
        hourlyRate: r?.hourlyRate ?? 30,
      },
    });
  }

  await prisma.produccionWorkOrderExpense.create({
    data: {
      workOrderId: wo.id,
      description: 'Flete de tableros desde el proveedor',
      amount: 150,
      currency: 'PEN',
      incurredAt: daysFromNow(-3),
    },
  });
}
