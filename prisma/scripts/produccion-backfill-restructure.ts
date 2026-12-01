/**
 * Backfill de la reestructuración de Producción. Idempotente: se puede repetir.
 * Hace, por cada Application con slug 'produccion':
 *  - moneda PEN en lo existente y avgUnitCost = unitCost (materiales sin promedio)
 *  - consumos de OT con unit_cost = 0 y cantidad > 0: unit_cost = promedio del material
 *    (o su costo de lista si no tiene promedio); imprime cuántos hay
 *  - kind = CATALOG en líneas de cotización/pedido; kind de OT = ORDER | STOCK
 *  - vincula líneas de BOM con materiales por nombre exacto (sin mayúsculas ni espacios extremos);
 *    si hay varios materiales con el mismo nombre, no vincula
 *  - estimados congelados de líneas existentes (estimateBackfilled = true), solo donde estén en NULL
 *  - lista de materiales de las OT PENDING | IN_PROGRESS sin líneas (copia de la BOM actual)
 *  - una línea de entrega por línea del pedido (cantidad completa) en entregas sin líneas
 *  - tipos de documento y métodos de pago por defecto
 *
 * Ejecutar UNA sola vez, antes del go-live, con la app inactiva; orden: SQL → backfill → codes.
 * Cuidado al repetirlo: las listas de materiales de OT solo se copian si la OT no tiene líneas
 * (borrar todas las líneas de una OT las recrea desde la BOM actual); las líneas de entrega solo se
 * crean en entregas sin líneas; avg_unit_cost = unit_cost solo donde avg = 0 (no pisa promedios reales).
 * Estimados: solo líneas de cotizaciones SENT/ACCEPTED y líneas de pedido, y solo donde sean NULL.
 *
 * Uso: pnpm run prisma:migrate:produccion-backfill [-- --dry-run]
 * Requiere que la migración 20261123120000_produccion_restructure ya esté aplicada.
 */
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  computeEffectiveBomQty,
  computeFurnitureUnitCost,
} from '../../src/modules/produccion/domain/costing/furniture-cost.calculator';
import { round2, round4 } from '../../src/modules/produccion/domain/utils/round';
import { createScriptLogger } from '../../src/shared/infrastructure/logging/script-logger';

const DRY = process.argv.includes('--dry-run');
const logger = createScriptLogger('Script:produccion-backfill-restructure');
const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! });
const prisma = new PrismaClient({ adapter });

const DEFAULT_DOCUMENT_TYPES = [
  { code: 'PLANO', label: 'Plano' },
  { code: 'FOTO_AVANCE', label: 'Foto de avance' },
  { code: 'GUIA_FIRMADA', label: 'Guía firmada' },
  { code: 'FICHA_TECNICA', label: 'Ficha técnica' },
  { code: 'OTRO', label: 'Otro' },
];
const DEFAULT_PAYMENT_METHODS = [
  { code: 'EFECTIVO', label: 'Efectivo' },
  { code: 'TRANSFERENCIA', label: 'Transferencia' },
  { code: 'YAPE_PLIN', label: 'Yape / Plin' },
  { code: 'TARJETA', label: 'Tarjeta' },
];
const CURRENCIES = ['PEN', 'USD', 'EUR'];

const counters: Record<string, number> = {};
const bump = (key: string, n = 1) => {
  counters[key] = (counters[key] ?? 0) + n;
};
const num = (v: unknown): number => (v == null ? 0 : Number(v));
const norm = (s: string) => s.trim().toLowerCase();

async function processApplication(applicationId: string) {
  const settings = await prisma.produccionAppSettings.findUnique({
    where: { applicationId },
  });
  const woodWaste = settings ? num(settings.woodWastePercent) : 10;

  // 1. Moneda y costo promedio ----------------------------------------------
  const badCurrency = { currency: { notIn: CURRENCIES } };
  for (const [key, model] of [
    ['quotationsCurrency', prisma.produccionQuotation],
    ['ordersCurrency', prisma.produccionOrder],
    ['purchaseOrdersCurrency', prisma.produccionPurchaseOrder],
  ] as const) {
    const where = { applicationId, ...badCurrency };
    const n = await (model as any).count({ where });
    if (n && !DRY) await (model as any).updateMany({ where, data: { currency: 'PEN' } });
    bump(key, n);
  }

  const [{ n: avgPending }] = await prisma.$queryRaw<{ n: bigint }[]>`
    SELECT COUNT(*)::bigint AS n FROM produccion_materials
    WHERE application_id = ${applicationId} AND avg_unit_cost = 0 AND unit_cost > 0`;
  if (Number(avgPending) && !DRY) {
    await prisma.$executeRaw`
      UPDATE produccion_materials SET avg_unit_cost = unit_cost
      WHERE application_id = ${applicationId} AND avg_unit_cost = 0 AND unit_cost > 0`;
  }
  bump('materialsAvgUnitCost', Number(avgPending));

  // 1b. Consumos legados sin costo -------------------------------------------
  // unit_cost = 0 con cantidad > 0: toma el promedio del material (o su costo de lista).
  // La tabla de consumos no tiene columna de costo total (se calcula qty × unit_cost).
  const [{ n: zeroCostConsumptions }] = await prisma.$queryRaw<{ n: bigint }[]>`
    SELECT COUNT(*)::bigint AS n
    FROM produccion_work_order_material_consumptions c
    JOIN produccion_materials m ON m.id = c.material_id
    WHERE m.application_id = ${applicationId} AND c.unit_cost = 0 AND c.quantity > 0`;
  logger.info(
    { event: 'backfill.consumptions-zero-cost', applicationId, count: Number(zeroCostConsumptions) },
    `${DRY ? '[dry-run] ' : ''}${Number(zeroCostConsumptions)} consumo(s) de OT con unit_cost = 0 y cantidad > 0`,
  );
  if (Number(zeroCostConsumptions) && !DRY) {
    await prisma.$executeRaw`
      UPDATE produccion_work_order_material_consumptions c
      SET unit_cost = COALESCE(NULLIF(m.avg_unit_cost, 0), m.unit_cost)
      FROM produccion_materials m
      WHERE m.id = c.material_id AND m.application_id = ${applicationId}
        AND c.unit_cost = 0 AND c.quantity > 0`;
  }
  bump('consumptionsUnitCost', Number(zeroCostConsumptions));

  // 2. kind de líneas y OT ---------------------------------------------------
  const kindWhere = { notIn: ['CATALOG', 'CUSTOM'] };
  const qlKind = await prisma.produccionQuotationLine.count({
    where: { quotation: { applicationId }, kind: kindWhere },
  });
  if (qlKind && !DRY) {
    await prisma.produccionQuotationLine.updateMany({
      where: { quotation: { applicationId }, kind: kindWhere },
      data: { kind: 'CATALOG' },
    });
  }
  bump('quotationLinesKind', qlKind);
  const olKind = await prisma.produccionOrderLine.count({
    where: { order: { applicationId }, kind: kindWhere },
  });
  if (olKind && !DRY) {
    await prisma.produccionOrderLine.updateMany({
      where: { order: { applicationId }, kind: kindWhere },
      data: { kind: 'CATALOG' },
    });
  }
  bump('orderLinesKind', olKind);

  // OT sin pedido (y sin líneas vinculadas a líneas de pedido) → STOCK
  const stockWos = await prisma.produccionWorkOrder.findMany({
    where: {
      applicationId,
      kind: 'ORDER',
      order: { is: null },
      lines: { none: { orderLineId: { not: null } } },
    },
    select: { id: true },
  });
  if (stockWos.length && !DRY) {
    await prisma.produccionWorkOrder.updateMany({
      where: { id: { in: stockWos.map((w) => w.id) } },
      data: { kind: 'STOCK' },
    });
  }
  bump('workOrdersKindStock', stockWos.length);

  // 3. Vincular BOM con materiales por nombre -------------------------------
  const materials = await prisma.produccionMaterial.findMany({
    where: { applicationId },
    select: { id: true, name: true },
  });
  const byName = new Map<string, string[]>();
  for (const m of materials) {
    const k = norm(m.name);
    byName.set(k, [...(byName.get(k) ?? []), m.id]);
  }
  const unlinked = await prisma.produccionFurnitureBomLine.findMany({
    where: { materialId: null, furniture: { applicationId } },
    select: { id: true, materialName: true },
  });
  const linkOverride = new Map<string, string>(); // para dry-run
  for (const l of unlinked) {
    const ids = byName.get(norm(l.materialName)) ?? [];
    if (ids.length === 1) {
      linkOverride.set(l.id, ids[0]);
      if (!DRY) {
        await prisma.produccionFurnitureBomLine.update({
          where: { id: l.id },
          data: { materialId: ids[0] },
        });
      }
      bump('bomLinesLinked');
    } else if (ids.length > 1) {
      bump('bomLinesAmbiguousSkipped');
    } else {
      bump('bomLinesNoMatch');
    }
  }

  // 4. Estimados -------------------------------------------------------------
  const catCfg = await prisma.produccionMaterialCategoryConfig.findMany({
    where: { applicationId },
    select: { code: true, appliesWaste: true },
  });
  const appliesWasteByCat = new Map(catCfg.map((c) => [c.code, c.appliesWaste]));

  const furnitureRows = await prisma.produccionFurniture.findMany({
    where: { applicationId },
    include: {
      bomLines: {
        orderBy: { sortOrder: 'asc' },
        include: { material: true },
      },
      laborEntries: true,
      extraExpenses: true,
    },
  });
  const furnitureById = new Map(furnitureRows.map((f) => [f.id, f]));
  const materialById = new Map<string, (typeof furnitureRows)[number]['bomLines'][number]['material']>();

  const resolveBom = async (f: (typeof furnitureRows)[number]) => {
    const out: {
      line: (typeof f.bomLines)[number];
      materialId: string | null;
      unitCost: number;
      categoryAppliesWaste: boolean;
    }[] = [];
    for (const l of f.bomLines) {
      const materialId = l.materialId ?? linkOverride.get(l.id) ?? null;
      let mat = l.material;
      if (!mat && materialId) {
        if (!materialById.has(materialId)) {
          materialById.set(
            materialId,
            await prisma.produccionMaterial.findUnique({ where: { id: materialId } }),
          );
        }
        mat = materialById.get(materialId) ?? null;
      }
      const unitCost = mat
        ? num(mat.avgUnitCost) > 0
          ? num(mat.avgUnitCost)
          : num(mat.unitCost)
        : num(l.unitCost);
      out.push({
        line: l,
        materialId,
        unitCost,
        categoryAppliesWaste: mat ? (appliesWasteByCat.get(mat.category) ?? false) : false,
      });
    }
    return out;
  };

  const breakdownCache = new Map<string, ReturnType<typeof computeFurnitureUnitCost>>();
  const breakdownOf = async (furnitureId: string) => {
    const hit = breakdownCache.get(furnitureId);
    if (hit) return hit;
    const f = furnitureById.get(furnitureId);
    if (!f) return null;
    const bom = await resolveBom(f);
    const b = computeFurnitureUnitCost({
      bom: bom.map((r) => ({
        quantity: num(r.line.quantity),
        wastePercent: r.line.wastePercent == null ? null : num(r.line.wastePercent),
        categoryAppliesWaste: r.categoryAppliesWaste,
        unitCost: r.unitCost,
      })),
      labor: f.laborEntries.map((e) => ({ hours: num(e.hours), hourlyRate: num(e.hourlyRate) })),
      extras: f.extraExpenses.map((e) => ({ amount: num(e.amount) })),
      woodWastePercent: woodWaste,
    });
    breakdownCache.set(furnitureId, b);
    return b;
  };

  const estimateData = (b: { materials: number; labor: number; extras: number; total: number }) => ({
    estMaterialsUnitCost: b.materials,
    estLaborUnitCost: b.labor,
    estExtrasUnitCost: b.extras,
    estimatedUnitCost: b.total,
    estimateBackfilled: true,
  });

  const qLines = await prisma.produccionQuotationLine.findMany({
    where: {
      quotation: { applicationId, status: { in: ['SENT', 'ACCEPTED'] } },
      estimatedUnitCost: null,
    },
    select: { id: true, furnitureId: true, description: true },
  });
  for (const l of qLines) {
    const b = await breakdownOf(l.furnitureId);
    if (!b) continue;
    if (!DRY) {
      await prisma.produccionQuotationLine.update({
        where: { id: l.id },
        data: {
          ...estimateData(b),
          ...(l.description === '' && { description: furnitureById.get(l.furnitureId)!.name }),
        },
      });
    }
    bump('quotationLinesEstimated');
  }
  const oLines = await prisma.produccionOrderLine.findMany({
    where: { order: { applicationId }, estimatedUnitCost: null },
    select: { id: true, furnitureId: true, description: true },
  });
  for (const l of oLines) {
    const b = await breakdownOf(l.furnitureId);
    if (!b) continue;
    if (!DRY) {
      await prisma.produccionOrderLine.update({
        where: { id: l.id },
        data: {
          ...estimateData(b),
          ...(l.description === '' && { description: furnitureById.get(l.furnitureId)!.name }),
        },
      });
    }
    bump('orderLinesEstimated');
  }

  // 5. OT: descripción de líneas, estimados y lista de materiales -----------
  const workOrders = await prisma.produccionWorkOrder.findMany({
    where: { applicationId },
    include: {
      lines: { orderBy: { createdAt: 'asc' } },
      _count: { select: { materialLines: true } },
    },
  });
  for (const wo of workOrders) {
    for (const wl of wo.lines) {
      if (wl.description === '') {
        const f = furnitureById.get(wl.furnitureId);
        if (f && !DRY) {
          await prisma.produccionWorkOrderLine.update({
            where: { id: wl.id },
            data: { description: f.name },
          });
        }
        bump('workOrderLinesDescription');
      }
    }

    // Estimados congelados de la OT (solo si siguen en 0)
    if (
      num(wo.estimatedMaterialsCost) === 0 &&
      num(wo.estimatedLaborCost) === 0 &&
      num(wo.estimatedExtrasCost) === 0 &&
      wo.lines.length > 0
    ) {
      let m = 0;
      let lab = 0;
      let ex = 0;
      for (const wl of wo.lines) {
        const b = await breakdownOf(wl.furnitureId);
        if (!b) continue;
        const q = num(wl.quantity);
        m += b.materials * q;
        lab += b.labor * q;
        ex += b.extras * q;
      }
      if ((m || lab || ex) && !DRY) {
        await prisma.produccionWorkOrder.update({
          where: { id: wo.id },
          data: {
            estimatedMaterialsCost: round2(m),
            estimatedLaborCost: round2(lab),
            estimatedExtrasCost: round2(ex),
          },
        });
      }
      if (m || lab || ex) bump('workOrdersEstimated');
    }

    // Lista de materiales propia de la OT
    if (
      (wo.status === 'PENDING' || wo.status === 'IN_PROGRESS') &&
      wo._count.materialLines === 0
    ) {
      const rows: {
        workOrderId: string;
        workOrderLineId: string;
        materialId: string | null;
        description: string;
        unit: string;
        plannedQty: number;
        estUnitCost: number;
        sortOrder: number;
      }[] = [];
      let sort = 0;
      for (const wl of wo.lines) {
        const f = furnitureById.get(wl.furnitureId);
        if (!f) continue;
        for (const r of await resolveBom(f)) {
          rows.push({
            workOrderId: wo.id,
            workOrderLineId: wl.id,
            materialId: r.materialId,
            description: r.line.materialName,
            unit: r.line.unit,
            plannedQty: round4(
              computeEffectiveBomQty(
                {
                  quantity: num(r.line.quantity),
                  wastePercent: r.line.wastePercent == null ? null : num(r.line.wastePercent),
                  categoryAppliesWaste: r.categoryAppliesWaste,
                },
                woodWaste,
              ) * num(wl.quantity),
            ),
            estUnitCost: r.unitCost,
            sortOrder: sort++,
          });
        }
      }
      if (rows.length && !DRY) {
        await prisma.produccionWorkOrderMaterialLine.createMany({ data: rows });
      }
      if (rows.length) {
        bump('workOrdersMaterialListCopied');
        bump('workOrderMaterialLinesCreated', rows.length);
      }
    }
  }

  // 6. Entregas: sin líneas, no canceladas. Si un pedido tiene varias, la cantidad completa va a
  //    la más temprana (scheduledAt, luego createdAt); las demás se revisan a mano.
  const deliveries = await prisma.produccionDelivery.findMany({
    where: { applicationId, status: { not: 'CANCELLED' } },
    include: { lines: { select: { id: true } }, order: { include: { lines: true } } },
  });
  const byOrder = new Map<string, typeof deliveries>();
  for (const d of deliveries) byOrder.set(d.orderId, [...(byOrder.get(d.orderId) ?? []), d]);
  for (const [orderId, list] of byOrder) {
    list.sort(
      (x, y) =>
        (x.scheduledAt?.getTime() ?? Infinity) - (y.scheduledAt?.getTime() ?? Infinity) ||
        x.createdAt.getTime() - y.createdAt.getTime(),
    );
    if (list.some((d) => d.lines.length > 0)) continue; // ya migrado
    if (list.length > 1) {
      bump('deliveriesManualReview', list.length - 1);
      logger.warn(
        { event: 'backfill.delivery.review' },
        `revisar manualmente: pedido ${orderId}, entregas ${list.map((d) => d.id).join(', ')} (líneas solo en ${list[0].id})`,
      );
    }
    const d = list[0];
    const data = d.order.lines.map((ol) => ({
      deliveryId: d.id,
      orderLineId: ol.id,
      quantity: ol.quantity,
    }));
    if (data.length && !DRY) {
      await prisma.produccionDeliveryLine.createMany({ data });
    }
    if (data.length) {
      bump('deliveriesWithLines');
      bump('deliveryLinesCreated', data.length);
    }
  }

  // 7. Tipos de documento y métodos de pago por defecto ---------------------
  for (const [i, t] of DEFAULT_DOCUMENT_TYPES.entries()) {
    const exists = await prisma.produccionDocumentTypeConfig.count({
      where: { applicationId, code: t.code },
    });
    if (exists) continue;
    if (!DRY) {
      await prisma.produccionDocumentTypeConfig.create({
        data: { applicationId, code: t.code, label: t.label, sortOrder: i, isActive: true },
      });
    }
    bump('documentTypesSeeded');
  }
  for (const [i, t] of DEFAULT_PAYMENT_METHODS.entries()) {
    const exists = await prisma.produccionPaymentMethodConfig.count({
      where: { applicationId, code: t.code },
    });
    if (exists) continue;
    if (!DRY) {
      await prisma.produccionPaymentMethodConfig.create({
        data: { applicationId, code: t.code, label: t.label, sortOrder: i, isActive: true },
      });
    }
    bump('paymentMethodsSeeded');
  }
}

async function main() {
  logger.info({ event: 'backfill.start' }, DRY ? 'MODO DRY-RUN: no se escribe nada.' : 'Aplicando backfill.');
  const apps = await prisma.application.findMany({
    where: { slug: 'produccion' },
    select: { id: true },
  });
  for (const app of apps) await processApplication(app.id);
  logger.info(
    { event: 'backfill.done' },
    `${DRY ? '[dry-run] ' : ''}${apps.length} aplicación(es) procesada(s). Contadores: ${JSON.stringify(counters)}`,
  );
}

main()
  .catch((e) => {
    logger.error({ event: 'backfill.failed', err: e }, 'Operación del script fallida');
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
