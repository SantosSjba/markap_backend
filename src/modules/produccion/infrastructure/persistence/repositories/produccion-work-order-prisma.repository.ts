import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../../../shared/infrastructure/database/prisma/prisma.service';
import { computeWorkOrderCost } from '../../../domain/costing/work-order-cost.calculator';
import { computeCommittedByMaterial } from '../../../domain/inventory/committed-stock';
import { planStockMovement } from '../../../domain/inventory/stock-ledger';
import type {
  ProduccionWorkOrderCloseResult,
  ProduccionWorkOrderCostInputs,
  ProduccionWorkOrderCreateWrite,
  ProduccionWorkOrderExpenseWrite,
  ProduccionWorkOrderHeaderPatch,
  ProduccionWorkOrderKind,
  ProduccionWorkOrderLaborLogWrite,
  ProduccionWorkOrderListQuery,
  ProduccionWorkOrderListRow,
  ProduccionWorkOrderMaterialLineWrite,
  ProduccionWorkOrderPriority,
  ProduccionWorkOrderRecord,
  ProduccionWorkOrderRepository,
  ProduccionWorkOrderStageStatus,
  ProduccionWorkOrderStatsData,
  ProduccionWorkOrderStatus,
  ProduccionWorkOrderStockItem,
} from '../../../domain/repositories/produccion-work-order.repository';
import { round2, round4 } from '../../../domain/utils/round';
import {
  finishedStockAfterClose,
  materialLineLimitError,
  netConsumedByMaterial,
  stageProgress,
  WORK_ORDER_NOT_IN_PROGRESS_MESSAGE,
  WORK_ORDER_NOT_OPEN_MESSAGE,
  WORK_ORDER_OPEN_STATUSES,
  WORK_ORDER_STAGES_PENDING_MESSAGE,
  type WorkOrderStagePatch,
} from '../../../domain/work-orders/work-order-rules';
import { lockProduccionMaterials } from './lock-produccion-materials';
import {
  dec,
  decOrNull,
  num,
  numOrNull,
  toDate,
} from './produccion-prisma.utils';

type Tx = Prisma.TransactionClient;

const OPEN = [...WORK_ORDER_OPEN_STATUSES];

const RECORD_INCLUDE = {
  client: { select: { fullName: true } },
  order: { select: { id: true, code: true, status: true } },
  lines: {
    include: { furniture: { select: { code: true, name: true } } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  },
  stages: { orderBy: { sortOrder: 'asc' } },
  materialLines: {
    include: { material: { select: { code: true } } },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
  },
  consumptions: {
    include: { material: { select: { code: true, name: true, unit: true } } },
    orderBy: { consumedAt: 'desc' },
  },
  laborLogs: { orderBy: [{ workedAt: 'desc' }, { createdAt: 'desc' }] },
  expenses: {
    include: { supplier: { select: { companyName: true } } },
    orderBy: [{ incurredAt: 'desc' }, { createdAt: 'desc' }],
  },
} satisfies Prisma.ProduccionWorkOrderInclude;

type RecordRow = Prisma.ProduccionWorkOrderGetPayload<{
  include: typeof RECORD_INCLUDE;
}>;

const iso = (d: Date | null | undefined): string | null =>
  d ? d.toISOString() : null;

/** `YYYY-MM-DD` (fecha Lima) → instante de medianoche en Lima (UTC-5). */
const limaMidnight = (d: string): Date => new Date(`${d}T05:00:00.000Z`);

function estimatedOf(r: {
  estimatedMaterialsCost: Prisma.Decimal;
  estimatedLaborCost: Prisma.Decimal;
  estimatedExtrasCost: Prisma.Decimal;
}) {
  const materials = num(r.estimatedMaterialsCost);
  const labor = num(r.estimatedLaborCost);
  const extras = num(r.estimatedExtrasCost);
  return {
    materials,
    labor,
    extras,
    total: round2(materials + labor + extras),
  };
}

function mapRecord(r: RecordRow): ProduccionWorkOrderRecord {
  return {
    id: r.id,
    applicationId: r.applicationId,
    code: r.code,
    legacyCode: r.legacyCode,
    kind: r.kind as ProduccionWorkOrderKind,
    status: r.status as ProduccionWorkOrderStatus,
    priority: r.priority as ProduccionWorkOrderPriority,
    clientId: r.clientId,
    clientName: r.client?.fullName ?? null,
    orderId: r.order?.id ?? null,
    orderCode: r.order?.code ?? null,
    orderStatus: r.order?.status ?? null,
    assignedTo: r.assignedTo,
    scheduledStart: iso(r.scheduledStart),
    scheduledEnd: iso(r.scheduledEnd),
    dueAt: iso(r.dueAt),
    startedAt: iso(r.startedAt),
    completedAt: iso(r.completedAt),
    closedAt: iso(r.closedAt),
    notes: r.notes,
    currentStageKey: r.currentStageKey,
    progressPercent: num(r.progressPercent),
    estimated: estimatedOf(r),
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    lines: r.lines.map((l) => ({
      id: l.id,
      orderLineId: l.orderLineId,
      furnitureId: l.furnitureId,
      furnitureCode: l.furniture.code,
      furnitureName: l.furniture.name,
      description: l.description || l.furniture.name,
      quantity: num(l.quantity),
      producedQty: num(l.producedQty),
      notes: l.notes,
    })),
    stages: r.stages.map((s) => ({
      id: s.id,
      stageKey: s.stageKey,
      label: s.label,
      sortOrder: s.sortOrder,
      status: s.status as ProduccionWorkOrderStageStatus,
      assignee: s.assignee,
      startedAt: iso(s.startedAt),
      completedAt: iso(s.completedAt),
      notes: s.notes,
    })),
    materialLines: r.materialLines.map((m) => ({
      id: m.id,
      workOrderLineId: m.workOrderLineId,
      materialId: m.materialId,
      materialCode: m.material?.code ?? null,
      description: m.description,
      unit: m.unit,
      plannedQty: num(m.plannedQty),
      estUnitCost: num(m.estUnitCost),
      sortOrder: m.sortOrder,
    })),
    consumptions: r.consumptions.map((c) => ({
      id: c.id,
      materialId: c.materialId,
      materialCode: c.material.code,
      materialName: c.material.name,
      unit: c.material.unit,
      quantity: num(c.quantity),
      unitCost: num(c.unitCost),
      stockMovementId: c.stockMovementId,
      notes: c.notes,
      consumedAt: c.consumedAt.toISOString(),
    })),
    laborLogs: r.laborLogs.map((l) => ({
      id: l.id,
      stageId: l.stageId,
      laborRateId: l.laborRateId,
      workerName: l.workerName,
      workedAt: l.workedAt.toISOString(),
      hours: num(l.hours),
      hourlyRate: num(l.hourlyRate),
      notes: l.notes,
    })),
    expenses: r.expenses.map((e) => ({
      id: e.id,
      description: e.description,
      amount: num(e.amount),
      currency: e.currency,
      exchangeRate: numOrNull(e.exchangeRate),
      incurredAt: e.incurredAt.toISOString(),
      supplierId: e.supplierId,
      supplierName: e.supplier?.companyName ?? null,
      archivoId: e.archivoId,
    })),
  };
}

function isUniqueViolation(e: unknown): boolean {
  return (
    e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002'
  );
}

@Injectable()
export class ProduccionWorkOrderPrismaRepository implements ProduccionWorkOrderRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Guarda al escribir: bloquea la fila de la OT si está en uno de los estados; si no, 409. */
  private async guard(
    tx: Tx,
    id: string,
    statuses: string[],
    message: string,
  ): Promise<void> {
    const res = await tx.produccionWorkOrder.updateMany({
      where: { id, status: { in: statuses } },
      data: { updatedAt: new Date() },
    });
    if (res.count === 0) throw new ConflictException(message);
  }

  private async applicationIdBySlug(slug: string): Promise<string | null> {
    const app = await this.prisma.application.findUnique({
      where: { slug: slug.trim() },
      select: { id: true },
    });
    return app?.id ?? null;
  }

  // ─── Consultas ────────────────────────────────────────────────────────────

  async list(
    query: ProduccionWorkOrderListQuery,
  ): Promise<{ data: ProduccionWorkOrderListRow[]; total: number }> {
    const appId = await this.applicationIdBySlug(query.applicationSlug);
    if (!appId) return { data: [], total: 0 };
    const and: Prisma.ProduccionWorkOrderWhereInput[] = [
      { applicationId: appId },
    ];
    if (query.statuses?.length) and.push({ status: { in: query.statuses } });
    if (query.stageKey) and.push({ currentStageKey: query.stageKey });
    if (query.kind) and.push({ kind: query.kind });
    if (query.priority) and.push({ priority: query.priority });
    if (query.clientId) and.push({ clientId: query.clientId });
    if (query.assignedTo)
      and.push({
        assignedTo: { contains: query.assignedTo, mode: 'insensitive' },
      });
    if (query.overdueBefore) {
      const d = toDate(query.overdueBefore)!;
      and.push({
        status: { in: OPEN },
        OR: [{ dueAt: { lt: d } }, { dueAt: null, scheduledEnd: { lt: d } }],
      });
    }
    if (query.search?.trim()) {
      const q = query.search.trim();
      and.push({
        OR: [
          { code: { contains: q, mode: 'insensitive' } },
          { legacyCode: { contains: q, mode: 'insensitive' } },
          { client: { fullName: { contains: q, mode: 'insensitive' } } },
          { order: { code: { contains: q, mode: 'insensitive' } } },
          {
            lines: {
              some: {
                OR: [
                  { description: { contains: q, mode: 'insensitive' } },
                  { furniture: { name: { contains: q, mode: 'insensitive' } } },
                  { furniture: { code: { contains: q, mode: 'insensitive' } } },
                ],
              },
            },
          },
        ],
      });
    }
    const where = { AND: and };
    const [rows, total] = await Promise.all([
      this.prisma.produccionWorkOrder.findMany({
        where,
        include: {
          client: { select: { fullName: true } },
          order: { select: { id: true, code: true } },
          lines: {
            select: {
              description: true,
              quantity: true,
              furniture: { select: { name: true } },
            },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            take: 1,
          },
          stages: { select: { stageKey: true, label: true } },
          _count: { select: { lines: true } },
        },
        orderBy: { updatedAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.produccionWorkOrder.count({ where }),
    ]);
    return {
      total,
      data: rows.map((r) => ({
        id: r.id,
        code: r.code,
        legacyCode: r.legacyCode,
        kind: r.kind as ProduccionWorkOrderKind,
        status: r.status as ProduccionWorkOrderStatus,
        priority: r.priority as ProduccionWorkOrderPriority,
        clientId: r.clientId,
        clientName: r.client?.fullName ?? null,
        orderId: r.order?.id ?? null,
        orderCode: r.order?.code ?? null,
        currentStageKey: r.currentStageKey,
        currentStageLabel:
          r.stages.find((s) => s.stageKey === r.currentStageKey)?.label ?? null,
        progressPercent: num(r.progressPercent),
        assignedTo: r.assignedTo,
        scheduledStart: iso(r.scheduledStart),
        scheduledEnd: iso(r.scheduledEnd),
        dueAt: iso(r.dueAt),
        completedAt: iso(r.completedAt),
        firstLineDescription: r.lines[0]
          ? r.lines[0].description || r.lines[0].furniture.name
          : null,
        firstLineQuantity: r.lines[0] ? num(r.lines[0].quantity) : null,
        linesCount: r._count.lines,
        estimated: estimatedOf(r),
        updatedAt: r.updatedAt.toISOString(),
      })),
    };
  }

  async findCostInputs(
    ids: string[],
  ): Promise<Map<string, ProduccionWorkOrderCostInputs>> {
    const out = new Map<string, ProduccionWorkOrderCostInputs>();
    if (!ids.length) return out;
    for (const id of ids)
      out.set(id, { consumptions: [], laborLogs: [], expenses: [] });
    const where = { workOrderId: { in: ids } };
    const [consumptions, laborLogs, expenses] = await Promise.all([
      this.prisma.produccionWorkOrderMaterialConsumption.findMany({
        where,
        select: { workOrderId: true, quantity: true, unitCost: true },
      }),
      this.prisma.produccionWorkOrderLaborLog.findMany({
        where,
        select: { workOrderId: true, hours: true, hourlyRate: true },
      }),
      this.prisma.produccionWorkOrderExpense.findMany({
        where,
        select: { workOrderId: true, amount: true, exchangeRate: true },
      }),
    ]);
    for (const c of consumptions)
      out.get(c.workOrderId)!.consumptions.push({
        quantity: num(c.quantity),
        unitCost: num(c.unitCost),
      });
    for (const l of laborLogs)
      out.get(l.workOrderId)!.laborLogs.push({
        hours: num(l.hours),
        hourlyRate: num(l.hourlyRate),
      });
    for (const e of expenses)
      out.get(e.workOrderId)!.expenses.push({
        amount: num(e.amount),
        exchangeRate: numOrNull(e.exchangeRate),
      });
    return out;
  }

  async getStatsData(
    applicationSlug: string,
    range: { todayIso: string; monthStartIso: string; sinceIso: string },
  ): Promise<ProduccionWorkOrderStatsData> {
    const appId = await this.applicationIdBySlug(applicationSlug);
    if (!appId)
      return {
        total: 0,
        pending: 0,
        inProgress: 0,
        completed: 0,
        overdue: 0,
        completedThisMonth: 0,
        byStage: [],
        recentCompleted: [],
      };
    const today = toDate(range.todayIso)!;
    const [statusGroups, stageGroups, overdue, completedThisMonth, recent] =
      await Promise.all([
        this.prisma.produccionWorkOrder.groupBy({
          by: ['status'],
          where: { applicationId: appId },
          _count: { _all: true },
        }),
        this.prisma.produccionWorkOrder.groupBy({
          by: ['currentStageKey'],
          where: { applicationId: appId, status: 'IN_PROGRESS' },
          _count: { _all: true },
        }),
        this.prisma.produccionWorkOrder.count({
          where: {
            applicationId: appId,
            status: { in: OPEN },
            OR: [
              { dueAt: { lt: today } },
              { dueAt: null, scheduledEnd: { lt: today } },
            ],
          },
        }),
        this.prisma.produccionWorkOrder.count({
          where: {
            applicationId: appId,
            status: 'COMPLETED',
            completedAt: { gte: limaMidnight(range.monthStartIso) },
          },
        }),
        this.prisma.produccionWorkOrder.findMany({
          where: {
            applicationId: appId,
            status: 'COMPLETED',
            completedAt: { gte: limaMidnight(range.sinceIso) },
          },
          select: {
            id: true,
            estimatedMaterialsCost: true,
            estimatedLaborCost: true,
            estimatedExtrasCost: true,
          },
        }),
      ]);
    const byStatus = new Map(
      statusGroups.map((g) => [g.status, g._count._all]),
    );
    return {
      total: statusGroups.reduce((a, g) => a + g._count._all, 0),
      pending: byStatus.get('PENDING') ?? 0,
      inProgress: byStatus.get('IN_PROGRESS') ?? 0,
      completed: byStatus.get('COMPLETED') ?? 0,
      overdue,
      completedThisMonth,
      byStage: stageGroups.flatMap((g) =>
        g.currentStageKey
          ? [{ stageKey: g.currentStageKey, count: g._count._all }]
          : [],
      ),
      recentCompleted: recent.map((r) => ({
        id: r.id,
        estimated: estimatedOf(r),
      })),
    };
  }

  async findRecord(
    id: string,
    applicationSlug?: string,
  ): Promise<ProduccionWorkOrderRecord | null> {
    const row = await this.prisma.produccionWorkOrder.findFirst({
      where: {
        id,
        ...(applicationSlug?.trim()
          ? { application: { slug: applicationSlug.trim() } }
          : {}),
      },
      include: RECORD_INCLUDE,
    });
    return row ? mapRecord(row) : null;
  }

  async codeExists(applicationId: string, code: string): Promise<boolean> {
    const n = await this.prisma.produccionWorkOrder.count({
      where: { applicationId, code },
    });
    return n > 0;
  }

  async findFurniture(applicationId: string, ids: string[]) {
    if (!ids.length) return [];
    const rows = await this.prisma.produccionFurniture.findMany({
      where: { applicationId, id: { in: ids } },
      select: {
        id: true,
        code: true,
        name: true,
        isCustom: true,
        finishedStockQty: true,
        finishedStockAvgCost: true,
      },
    });
    return rows.map((f) => ({
      id: f.id,
      code: f.code,
      name: f.name,
      isCustom: f.isCustom,
      finishedStockQty: num(f.finishedStockQty),
      finishedStockAvgCost: num(f.finishedStockAvgCost),
    }));
  }

  async findMaterials(applicationId: string, ids: string[]) {
    if (!ids.length) return [];
    const rows = await this.prisma.produccionMaterial.findMany({
      where: { applicationId, id: { in: ids } },
      select: {
        id: true,
        code: true,
        name: true,
        unit: true,
        currentStock: true,
        avgUnitCost: true,
      },
    });
    return rows.map((m) => ({
      id: m.id,
      code: m.code,
      name: m.name,
      unit: m.unit,
      currentStock: num(m.currentStock),
      avgUnitCost: num(m.avgUnitCost),
    }));
  }

  async findLaborRate(applicationId: string, id: string) {
    const r = await this.prisma.produccionLaborRate.findFirst({
      where: { id, applicationId },
      select: { id: true, name: true, hourlyRate: true },
    });
    return r ? { id: r.id, name: r.name, hourlyRate: num(r.hourlyRate) } : null;
  }

  async supplierExists(applicationId: string, id: string) {
    const n = await this.prisma.produccionSupplier.count({
      where: { id, applicationId },
    });
    return n > 0;
  }

  async committedByMaterial(
    materialIds: string[],
    excludeWorkOrderId: string | null,
  ): Promise<Map<string, number>> {
    if (!materialIds.length) return new Map();
    const lines = await this.prisma.produccionWorkOrderMaterialLine.findMany({
      where: {
        materialId: { in: materialIds },
        workOrder: { status: { in: OPEN } },
        ...(excludeWorkOrderId
          ? { workOrderId: { not: excludeWorkOrderId } }
          : {}),
      },
      select: { workOrderId: true, materialId: true, plannedQty: true },
    });
    if (!lines.length) return new Map();
    const consumptions =
      await this.prisma.produccionWorkOrderMaterialConsumption.findMany({
        where: {
          materialId: { in: materialIds },
          workOrderId: { in: [...new Set(lines.map((l) => l.workOrderId))] },
        },
        select: { workOrderId: true, materialId: true, quantity: true },
      });
    return computeCommittedByMaterial(
      lines.flatMap((l) =>
        l.materialId
          ? [
              {
                workOrderId: l.workOrderId,
                materialId: l.materialId,
                plannedQty: num(l.plannedQty),
              },
            ]
          : [],
      ),
      consumptions.map((c) => ({
        workOrderId: c.workOrderId,
        materialId: c.materialId,
        quantity: num(c.quantity),
      })),
    );
  }

  // ─── Escrituras ───────────────────────────────────────────────────────────

  async create(w: ProduccionWorkOrderCreateWrite): Promise<string> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const first = [...w.stages].sort(
          (a, b) => a.sortOrder - b.sortOrder,
        )[0];
        const wo = await tx.produccionWorkOrder.create({
          data: {
            applicationId: w.applicationId,
            code: w.code,
            kind: w.kind,
            clientId: w.clientId,
            status: 'PENDING',
            priority: w.priority,
            currentStageKey: first?.stageKey ?? null,
            progressPercent: dec(0),
            assignedTo: w.assignedTo,
            scheduledStart: toDate(w.scheduledStart),
            scheduledEnd: toDate(w.scheduledEnd),
            dueAt: toDate(w.dueAt),
            notes: w.notes,
            estimatedMaterialsCost: dec(w.estimated.materials),
            estimatedLaborCost: dec(w.estimated.labor),
            estimatedExtrasCost: dec(w.estimated.extras),
            stages: {
              create: w.stages.map((s) => ({
                stageKey: s.stageKey,
                label: s.label,
                sortOrder: s.sortOrder,
                status: 'PENDING',
              })),
            },
          },
          select: { id: true },
        });
        const lineIds = new Map<string, string>();
        for (const l of w.lines) {
          const row = await tx.produccionWorkOrderLine.create({
            data: {
              workOrderId: wo.id,
              orderLineId: l.orderLineId,
              furnitureId: l.furnitureId,
              description: l.description,
              quantity: dec(l.quantity),
              notes: l.notes,
            },
            select: { id: true },
          });
          lineIds.set(l.key, row.id);
        }
        if (w.materialLines.length)
          await tx.produccionWorkOrderMaterialLine.createMany({
            data: w.materialLines.map((m) => ({
              workOrderId: wo.id,
              workOrderLineId: m.lineKey
                ? (lineIds.get(m.lineKey) ?? null)
                : null,
              materialId: m.materialId,
              description: m.description,
              unit: m.unit,
              plannedQty: dec(m.plannedQty),
              estUnitCost: dec(m.estUnitCost),
              sortOrder: m.sortOrder,
            })),
          });
        if (w.orderId) {
          const res = await tx.produccionOrder.updateMany({
            where: {
              id: w.orderId,
              applicationId: w.applicationId,
              workOrderId: null,
              status: 'CONFIRMED',
            },
            data: { workOrderId: wo.id, status: 'IN_PRODUCTION' },
          });
          if (res.count === 0)
            throw new ConflictException(
              'Confirma el pedido antes de generar la OT (o ya tiene una OT)',
            );
        }
        return wo.id;
      });
    } catch (e) {
      if (isUniqueViolation(e))
        throw new ConflictException(
          `Ya existe una OT con el código ${w.code} (o el pedido ya tiene OT); reintenta`,
        );
      throw e;
    }
  }

  async updateHeader(id: string, patch: ProduccionWorkOrderHeaderPatch) {
    const data: Prisma.ProduccionWorkOrderUncheckedUpdateManyInput = {};
    if (patch.priority !== undefined) data.priority = patch.priority;
    if (patch.assignedTo !== undefined) data.assignedTo = patch.assignedTo;
    if (patch.scheduledStart !== undefined)
      data.scheduledStart = toDate(patch.scheduledStart);
    if (patch.scheduledEnd !== undefined)
      data.scheduledEnd = toDate(patch.scheduledEnd);
    if (patch.dueAt !== undefined) data.dueAt = toDate(patch.dueAt);
    if (patch.notes !== undefined) data.notes = patch.notes;
    const res = await this.prisma.produccionWorkOrder.updateMany({
      where: { id, status: { in: OPEN } },
      data,
    });
    if (res.count === 0)
      throw new ConflictException(WORK_ORDER_NOT_OPEN_MESSAGE);
  }

  private async refreshProgress(tx: Tx, id: string) {
    const stages = await tx.produccionWorkOrderStage.findMany({
      where: { workOrderId: id },
      select: { stageKey: true, status: true, sortOrder: true },
    });
    const p = stageProgress(stages);
    await tx.produccionWorkOrder.update({
      where: { id },
      data: {
        progressPercent: dec(p.progressPercent),
        currentStageKey: p.currentStageKey,
      },
    });
  }

  async start(id: string, firstStageId: string | null, now: Date) {
    await this.prisma.$transaction(async (tx) => {
      const res = await tx.produccionWorkOrder.updateMany({
        where: { id, status: 'PENDING' },
        data: { status: 'IN_PROGRESS', startedAt: now },
      });
      if (res.count === 0)
        throw new ConflictException('Solo una OT pendiente puede iniciarse');
      if (firstStageId)
        await tx.produccionWorkOrderStage.updateMany({
          where: { id: firstStageId, workOrderId: id, status: 'PENDING' },
          data: { status: 'IN_PROGRESS', startedAt: now },
        });
      await this.refreshProgress(tx, id);
    });
  }

  async updateStages(id: string, patches: WorkOrderStagePatch[]) {
    await this.prisma.$transaction(async (tx) => {
      await this.guard(tx, id, OPEN, WORK_ORDER_NOT_OPEN_MESSAGE);
      for (const p of patches) {
        const data: Prisma.ProduccionWorkOrderStageUncheckedUpdateManyInput =
          {};
        if (p.status !== undefined) data.status = p.status;
        if (p.startedAt !== undefined) data.startedAt = p.startedAt;
        if (p.completedAt !== undefined) data.completedAt = p.completedAt;
        if (p.assignee !== undefined) data.assignee = p.assignee;
        if (p.notes !== undefined) data.notes = p.notes;
        const res = await tx.produccionWorkOrderStage.updateMany({
          where: { id: p.id, workOrderId: id },
          data,
        });
        if (res.count === 0) throw new NotFoundException('Etapa no encontrada');
      }
      // Avance con las etapas tal como quedaron en esta transacción.
      await this.refreshProgress(tx, id);
    });
  }

  async addMaterialLine(id: string, w: ProduccionWorkOrderMaterialLineWrite) {
    return this.prisma.$transaction(async (tx) => {
      await this.guard(tx, id, OPEN, WORK_ORDER_NOT_OPEN_MESSAGE);
      const max = await tx.produccionWorkOrderMaterialLine.aggregate({
        where: { workOrderId: id },
        _max: { sortOrder: true },
      });
      const row = await tx.produccionWorkOrderMaterialLine.create({
        data: {
          workOrderId: id,
          materialId: w.materialId,
          description: w.description,
          unit: w.unit,
          plannedQty: dec(w.plannedQty),
          estUnitCost: dec(w.estUnitCost),
          sortOrder: (max._max.sortOrder ?? -1) + 1,
        },
        select: { id: true },
      });
      return row.id;
    });
  }

  async updateMaterialLine(
    id: string,
    lineId: string,
    patch: Partial<ProduccionWorkOrderMaterialLineWrite>,
  ) {
    const data: Prisma.ProduccionWorkOrderMaterialLineUncheckedUpdateManyInput =
      {};
    if (patch.materialId !== undefined) data.materialId = patch.materialId;
    if (patch.description !== undefined) data.description = patch.description;
    if (patch.unit !== undefined) data.unit = patch.unit;
    if (patch.plannedQty !== undefined) data.plannedQty = dec(patch.plannedQty);
    if (patch.estUnitCost !== undefined)
      data.estUnitCost = dec(patch.estUnitCost);
    await this.prisma.$transaction(async (tx) => {
      await this.guard(tx, id, OPEN, WORK_ORDER_NOT_OPEN_MESSAGE);
      if (patch.plannedQty !== undefined || patch.materialId !== undefined)
        await this.assertLineLimit(tx, id, lineId, {
          kind: 'update',
          plannedQty: patch.plannedQty,
          materialId: patch.materialId,
        });
      const res = await tx.produccionWorkOrderMaterialLine.updateMany({
        where: { id: lineId, workOrderId: id },
        data,
      });
      if (res.count === 0)
        throw new NotFoundException('Línea de material no encontrada');
    });
  }

  async deleteMaterialLine(id: string, lineId: string) {
    await this.prisma.$transaction(async (tx) => {
      await this.guard(tx, id, OPEN, WORK_ORDER_NOT_OPEN_MESSAGE);
      await this.assertLineLimit(tx, id, lineId, { kind: 'delete' });
      const res = await tx.produccionWorkOrderMaterialLine.deleteMany({
        where: { id: lineId, workOrderId: id },
      });
      if (res.count === 0)
        throw new NotFoundException('Línea de material no encontrada');
    });
  }

  /** Lee líneas y consumos con la OT bloqueada (guard) y aplica los límites de dominio. */
  private async assertLineLimit(
    tx: Tx,
    id: string,
    lineId: string,
    change: Parameters<typeof materialLineLimitError>[3],
  ) {
    const [lines, consumptions] = await Promise.all([
      tx.produccionWorkOrderMaterialLine.findMany({
        where: { workOrderId: id },
        select: {
          id: true,
          materialId: true,
          plannedQty: true,
          sortOrder: true,
          unit: true,
        },
      }),
      tx.produccionWorkOrderMaterialConsumption.findMany({
        where: { workOrderId: id },
        select: { materialId: true, quantity: true },
      }),
    ]);
    const err = materialLineLimitError(
      lines.map((l) => ({ ...l, plannedQty: num(l.plannedQty) })),
      consumptions.map((c) => ({
        materialId: c.materialId,
        quantity: num(c.quantity),
      })),
      lineId,
      change,
    );
    if (err)
      throw err.status === 409
        ? new ConflictException(err.message)
        : new BadRequestException(err.message);
  }

  async consume(id: string, items: ProduccionWorkOrderStockItem[]) {
    const warnings: string[] = [];
    const consumptionIds: string[] = [];
    await this.prisma.$transaction(async (tx) => {
      await this.guard(
        tx,
        id,
        ['IN_PROGRESS'],
        WORK_ORDER_NOT_IN_PROGRESS_MESSAGE,
      );
      const wo = await tx.produccionWorkOrder.findUniqueOrThrow({
        where: { id },
        select: { applicationId: true, code: true },
      });
      await lockProduccionMaterials(
        tx,
        items.map((i) => i.materialId),
      );
      for (const item of items) {
        const material = await tx.produccionMaterial.findFirst({
          where: { id: item.materialId, applicationId: wo.applicationId },
        });
        if (!material) throw new BadRequestException('Material no encontrado');
        // Las salidas no recalculan el promedio; se valorizan al promedio vigente.
        // Se permite stock negativo: se devuelve una advertencia en lugar de fallar.
        const plan = planStockMovement({
          currentStock: num(material.currentStock),
          avgUnitCost: num(material.avgUnitCost),
          type: 'OUT',
          quantity: item.quantity,
          materialLabel: material.name,
        });
        if (plan.warning) warnings.push(plan.warning);
        await tx.produccionMaterial.update({
          where: { id: material.id },
          data: { currentStock: dec(plan.stockAfter) },
        });
        const movement = await tx.produccionStockMovement.create({
          data: {
            materialId: material.id,
            movementType: 'OUT',
            quantity: dec(plan.movementQty),
            balanceAfter: dec(plan.stockAfter),
            unitCost: dec(plan.unitCost),
            totalCost: dec(plan.totalCost),
            sourceType: 'WORK_ORDER',
            sourceId: id,
            reference: wo.code,
            notes: item.notes || `Consumo OT ${wo.code}`,
          },
          select: { id: true },
        });
        const row = await tx.produccionWorkOrderMaterialConsumption.create({
          data: {
            workOrderId: id,
            materialId: material.id,
            quantity: dec(item.quantity),
            unitCost: dec(plan.unitCost),
            stockMovementId: movement.id,
            notes: item.notes,
          },
          select: { id: true },
        });
        consumptionIds.push(row.id);
      }
    });
    return { consumptionIds, warnings };
  }

  async returnMaterials(id: string, items: ProduccionWorkOrderStockItem[]) {
    const consumptionIds: string[] = [];
    await this.prisma.$transaction(async (tx) => {
      await this.guard(
        tx,
        id,
        ['IN_PROGRESS', 'CANCELLED'],
        'Solo se devuelven materiales de una OT en proceso o cancelada',
      );
      const wo = await tx.produccionWorkOrder.findUniqueOrThrow({
        where: { id },
        select: { applicationId: true, code: true },
      });
      const materialIds = [...new Set(items.map((i) => i.materialId))];
      await lockProduccionMaterials(tx, materialIds);
      const rows = await tx.produccionWorkOrderMaterialConsumption.findMany({
        where: { workOrderId: id, materialId: { in: materialIds } },
        select: { materialId: true, quantity: true, unitCost: true },
      });
      const net = netConsumedByMaterial(
        rows.map((r) => ({
          materialId: r.materialId,
          quantity: num(r.quantity),
          unitCost: num(r.unitCost),
        })),
      );
      const left = new Map([...net].map(([k, v]) => [k, v.netQty]));
      for (const item of items) {
        const material = await tx.produccionMaterial.findFirst({
          where: { id: item.materialId, applicationId: wo.applicationId },
        });
        if (!material) throw new BadRequestException('Material no encontrado');
        const available = left.get(item.materialId) ?? 0;
        if (item.quantity > available)
          throw new BadRequestException(
            `No se puede devolver más de lo consumido de ${material.name} (${available})`,
          );
        left.set(item.materialId, round4(available - item.quantity));
        const unitCost = net.get(item.materialId)!.avgUnitCost;
        // Reingreso al costo promedio de las salidas de esta OT (recalcula el promedio).
        const plan = planStockMovement({
          currentStock: num(material.currentStock),
          avgUnitCost: num(material.avgUnitCost),
          type: 'IN',
          quantity: item.quantity,
          unitCostBase: unitCost,
          materialLabel: material.name,
        });
        await tx.produccionMaterial.update({
          where: { id: material.id },
          data: {
            currentStock: dec(plan.stockAfter),
            avgUnitCost: dec(plan.avgAfter),
          },
        });
        const movement = await tx.produccionStockMovement.create({
          data: {
            materialId: material.id,
            movementType: 'IN',
            quantity: dec(plan.movementQty),
            balanceAfter: dec(plan.stockAfter),
            unitCost: dec(plan.unitCost),
            totalCost: dec(plan.totalCost),
            sourceType: 'RETURN',
            sourceId: id,
            reference: wo.code,
            notes: item.notes || `Devolución OT ${wo.code}`,
          },
          select: { id: true },
        });
        const row = await tx.produccionWorkOrderMaterialConsumption.create({
          data: {
            workOrderId: id,
            materialId: material.id,
            quantity: dec(-item.quantity),
            unitCost: dec(unitCost),
            stockMovementId: movement.id,
            notes: item.notes || 'Devolución',
          },
          select: { id: true },
        });
        consumptionIds.push(row.id);
      }
    });
    return { consumptionIds };
  }

  async addLaborLog(id: string, w: ProduccionWorkOrderLaborLogWrite) {
    return this.prisma.$transaction(async (tx) => {
      await this.guard(
        tx,
        id,
        ['IN_PROGRESS'],
        WORK_ORDER_NOT_IN_PROGRESS_MESSAGE,
      );
      const row = await tx.produccionWorkOrderLaborLog.create({
        data: {
          workOrderId: id,
          stageId: w.stageId,
          laborRateId: w.laborRateId,
          workerName: w.workerName,
          workedAt: toDate(w.workedAt)!,
          hours: dec(round2(w.hours)),
          hourlyRate: dec(w.hourlyRate),
          notes: w.notes,
        },
        select: { id: true },
      });
      return row.id;
    });
  }

  async updateLaborLog(
    id: string,
    logId: string,
    patch: Partial<ProduccionWorkOrderLaborLogWrite>,
  ) {
    const data: Prisma.ProduccionWorkOrderLaborLogUncheckedUpdateManyInput = {};
    if (patch.stageId !== undefined) data.stageId = patch.stageId;
    if (patch.laborRateId !== undefined) data.laborRateId = patch.laborRateId;
    if (patch.workerName !== undefined) data.workerName = patch.workerName;
    if (patch.workedAt !== undefined) data.workedAt = toDate(patch.workedAt)!;
    if (patch.hours !== undefined) data.hours = dec(round2(patch.hours));
    if (patch.hourlyRate !== undefined) data.hourlyRate = dec(patch.hourlyRate);
    if (patch.notes !== undefined) data.notes = patch.notes;
    await this.prisma.$transaction(async (tx) => {
      await this.guard(
        tx,
        id,
        ['IN_PROGRESS'],
        WORK_ORDER_NOT_IN_PROGRESS_MESSAGE,
      );
      const res = await tx.produccionWorkOrderLaborLog.updateMany({
        where: { id: logId, workOrderId: id },
        data,
      });
      if (res.count === 0)
        throw new NotFoundException('Registro de horas no encontrado');
    });
  }

  async deleteLaborLog(id: string, logId: string) {
    await this.prisma.$transaction(async (tx) => {
      await this.guard(
        tx,
        id,
        ['IN_PROGRESS'],
        WORK_ORDER_NOT_IN_PROGRESS_MESSAGE,
      );
      const res = await tx.produccionWorkOrderLaborLog.deleteMany({
        where: { id: logId, workOrderId: id },
      });
      if (res.count === 0)
        throw new NotFoundException('Registro de horas no encontrado');
    });
  }

  async addExpense(id: string, w: ProduccionWorkOrderExpenseWrite) {
    return this.prisma.$transaction(async (tx) => {
      await this.guard(
        tx,
        id,
        ['IN_PROGRESS'],
        WORK_ORDER_NOT_IN_PROGRESS_MESSAGE,
      );
      const row = await tx.produccionWorkOrderExpense.create({
        data: {
          workOrderId: id,
          description: w.description,
          amount: dec(w.amount),
          currency: w.currency,
          exchangeRate: decOrNull(w.exchangeRate),
          incurredAt: toDate(w.incurredAt)!,
          supplierId: w.supplierId,
          archivoId: w.archivoId,
        },
        select: { id: true },
      });
      return row.id;
    });
  }

  async updateExpense(
    id: string,
    expenseId: string,
    patch: Partial<ProduccionWorkOrderExpenseWrite>,
  ) {
    const data: Prisma.ProduccionWorkOrderExpenseUncheckedUpdateManyInput = {};
    if (patch.description !== undefined) data.description = patch.description;
    if (patch.amount !== undefined) data.amount = dec(patch.amount);
    if (patch.currency !== undefined) data.currency = patch.currency;
    if (patch.exchangeRate !== undefined)
      data.exchangeRate = decOrNull(patch.exchangeRate);
    if (patch.incurredAt !== undefined)
      data.incurredAt = toDate(patch.incurredAt)!;
    if (patch.supplierId !== undefined) data.supplierId = patch.supplierId;
    if (patch.archivoId !== undefined) data.archivoId = patch.archivoId;
    await this.prisma.$transaction(async (tx) => {
      await this.guard(
        tx,
        id,
        ['IN_PROGRESS'],
        WORK_ORDER_NOT_IN_PROGRESS_MESSAGE,
      );
      const res = await tx.produccionWorkOrderExpense.updateMany({
        where: { id: expenseId, workOrderId: id },
        data,
      });
      if (res.count === 0) throw new NotFoundException('Gasto no encontrado');
    });
  }

  async deleteExpense(id: string, expenseId: string) {
    await this.prisma.$transaction(async (tx) => {
      await this.guard(
        tx,
        id,
        ['IN_PROGRESS'],
        WORK_ORDER_NOT_IN_PROGRESS_MESSAGE,
      );
      const res = await tx.produccionWorkOrderExpense.deleteMany({
        where: { id: expenseId, workOrderId: id },
      });
      if (res.count === 0) throw new NotFoundException('Gasto no encontrado');
    });
  }

  async close(
    id: string,
    input: { producedQty: number | null; now: Date },
  ): Promise<ProduccionWorkOrderCloseResult> {
    return this.prisma.$transaction(async (tx) => {
      const res = await tx.produccionWorkOrder.updateMany({
        where: {
          id,
          status: 'IN_PROGRESS',
          stages: { some: {}, every: { status: 'DONE' } },
        },
        data: {
          status: 'COMPLETED',
          completedAt: input.now,
          closedAt: input.now,
          progressPercent: dec(100),
        },
      });
      if (res.count === 0) {
        const cur = await tx.produccionWorkOrder.findUnique({
          where: { id },
          select: { status: true },
        });
        throw new ConflictException(
          cur?.status === 'IN_PROGRESS'
            ? WORK_ORDER_STAGES_PENDING_MESSAGE
            : 'Solo una OT en proceso puede cerrarse',
        );
      }
      const wo = await tx.produccionWorkOrder.findUniqueOrThrow({
        where: { id },
        select: {
          kind: true,
          estimatedMaterialsCost: true,
          estimatedLaborCost: true,
          estimatedExtrasCost: true,
          lines: {
            select: { id: true, furnitureId: true, quantity: true },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          },
          consumptions: { select: { quantity: true, unitCost: true } },
          laborLogs: { select: { hours: true, hourlyRate: true } },
          expenses: { select: { amount: true, exchangeRate: true } },
        },
      });
      if (wo.kind !== 'STOCK') {
        await tx.produccionOrder.updateMany({
          where: { workOrderId: id, status: 'IN_PRODUCTION' },
          data: { status: 'READY' },
        });
        for (const l of wo.lines)
          await tx.produccionWorkOrderLine.update({
            where: { id: l.id },
            data: { producedQty: l.quantity },
          });
        return { finishedStock: null };
      }
      const line = wo.lines[0];
      if (!line) return { finishedStock: null };
      const producedQty = round4(input.producedQty ?? num(line.quantity));
      const actual = computeWorkOrderCost({
        estimated: estimatedOf(wo),
        consumptions: wo.consumptions.map((c) => ({
          quantity: num(c.quantity),
          unitCost: num(c.unitCost),
        })),
        laborLogs: wo.laborLogs.map((l) => ({
          hours: num(l.hours),
          hourlyRate: num(l.hourlyRate),
        })),
        expenses: wo.expenses.map((e) => ({
          amount: num(e.amount),
          exchangeRate: numOrNull(e.exchangeRate),
        })),
      }).actual;
      // eslint-disable-next-line no-restricted-properties -- Bloqueo transaccional de lectura; no modifica filas.
      await tx.$queryRaw`SELECT id FROM produccion_furniture WHERE id = ${line.furnitureId} FOR UPDATE`;
      const f = await tx.produccionFurniture.findUniqueOrThrow({
        where: { id: line.furnitureId },
        select: { finishedStockQty: true, finishedStockAvgCost: true },
      });
      const next = finishedStockAfterClose(
        num(f.finishedStockQty),
        num(f.finishedStockAvgCost),
        producedQty,
        actual.total,
      );
      await tx.produccionFurniture.update({
        where: { id: line.furnitureId },
        data: {
          finishedStockQty: dec(next.qty),
          finishedStockAvgCost: dec(next.avgCost),
        },
      });
      await tx.produccionWorkOrderLine.update({
        where: { id: line.id },
        data: { producedQty: dec(producedQty) },
      });
      return {
        finishedStock: {
          furnitureId: line.furnitureId,
          producedQty,
          qtyAfter: next.qty,
          avgCostAfter: next.avgCost,
          unitActualCost: next.unitActualCost,
        },
      };
    });
  }

  /** Pedido en producción → CONFIRMED y sin OT (para poder generar otra, con sufijo -B). */
  private async releaseOrder(tx: Tx, id: string) {
    await tx.produccionOrder.updateMany({
      where: { workOrderId: id, status: 'IN_PRODUCTION' },
      data: { status: 'CONFIRMED', workOrderId: null },
    });
  }

  async cancel(id: string) {
    await this.prisma.$transaction(async (tx) => {
      const res = await tx.produccionWorkOrder.updateMany({
        where: { id, status: { in: OPEN } },
        data: { status: 'CANCELLED' },
      });
      if (res.count === 0)
        throw new ConflictException(
          'Solo se cancela una OT pendiente o en proceso',
        );
      await this.releaseOrder(tx, id);
    });
  }

  async delete(id: string) {
    await this.prisma.$transaction(async (tx) => {
      await this.guard(
        tx,
        id,
        ['PENDING'],
        'Solo se pueden eliminar OT pendientes',
      );
      await this.releaseOrder(tx, id);
      await tx.produccionWorkOrder.delete({ where: { id } });
    });
  }
}
