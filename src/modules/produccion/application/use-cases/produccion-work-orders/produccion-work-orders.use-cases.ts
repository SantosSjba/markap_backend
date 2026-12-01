import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { FileStoragePort } from '../../../../../shared/application/ports/file-storage.port';
import { assertProduccionArchivo } from '../produccion-documents/produccion-archivo';
import { PRODUCCION_NUMBERING_SERIES_KEYS } from '../../../domain/constants/produccion-config.defaults';
import type { CostBreakdown } from '../../../domain/costing/furniture-cost.calculator';
import type { FurnitureCostingInputs } from '../../../domain/repositories/produccion-furniture-costing.repository';
import type {
  ProduccionWorkOrderExpenseWrite,
  ProduccionWorkOrderKind,
  ProduccionWorkOrderLaborLogWrite,
  ProduccionWorkOrderListRow,
  ProduccionWorkOrderMaterialLineWrite,
  ProduccionWorkOrderPriority,
  ProduccionWorkOrderRecord,
  ProduccionWorkOrderStageStatus,
  ProduccionWorkOrderStatus,
  ProduccionWorkOrderStockItem,
} from '../../../domain/repositories/produccion-work-order.repository';
import {
  addDaysToIsoDate,
  limaTodayIso,
} from '../../../domain/sales/quotation-rules';
import { round2, round4 } from '../../../domain/utils/round';
import {
  allocateConsumedToLines,
  buildWorkOrderMaterialLines,
  hasNetConsumptions,
  isWorkOrderOverdue,
  netConsumedByMaterial,
  planStageUpdate,
  proposeConsumption,
  WORK_ORDER_NOT_IN_PROGRESS_MESSAGE,
  WORK_ORDER_NOT_OPEN_MESSAGE,
  WORK_ORDER_OPEN_STATUSES,
  WORK_ORDER_RATE_REQUIRED_MESSAGE,
  WORK_ORDER_STAGES_PENDING_MESSAGE,
  type WorkOrderBomLine,
} from '../../../domain/work-orders/work-order-rules';
import { computeFurnitureCosting } from '../produccion-furniture-costing/produccion-furniture-costing.use-cases';
import {
  allocateProduccionCode,
  parseCurrency,
  seriesPrefix,
} from '../produccion-sales/produccion-sales-codes';
import {
  assertProduccion,
  ProduccionWorkOrdersSupport,
  resolveWorkOrderStages,
  SLUG,
  workOrderCostSummary,
} from './produccion-work-orders.support';

// ─── Helpers ────────────────────────────────────────────────────────────────

const text = (v: string | null | undefined): string | null =>
  v?.trim() ? v.trim() : null;

function isOpen(status: string): boolean {
  return (WORK_ORDER_OPEN_STATUSES as readonly string[]).includes(status);
}

function assertOpen(r: ProduccionWorkOrderRecord) {
  if (!isOpen(r.status))
    throw new ConflictException(WORK_ORDER_NOT_OPEN_MESSAGE);
}

function assertInProgress(r: ProduccionWorkOrderRecord) {
  if (r.status !== 'IN_PROGRESS')
    throw new ConflictException(WORK_ORDER_NOT_IN_PROGRESS_MESSAGE);
}

function positive(n: number | null | undefined, label: string): number {
  if (n == null || !Number.isFinite(n) || n <= 0)
    throw new BadRequestException(`El campo «${label}» debe ser mayor que 0`);
  return n;
}

/** Horas con 2 decimales (lo que guarda la columna); deben quedar > 0. */
function hoursOf(n: number | null | undefined): number {
  const h = round2(positive(n, 'horas'));
  if (h <= 0)
    throw new BadRequestException('El campo «horas» debe ser mayor que 0');
  return h;
}

/** BOM vigente del mueble con cantidad efectiva (desperdicio) y costo unitario base. */
export function workOrderBomLines(
  inputs: FurnitureCostingInputs,
): WorkOrderBomLine[] {
  return computeFurnitureCosting(inputs, {}).lines.bom.map((b) => ({
    materialId: b.linkedToInventory ? b.materialId : null,
    description: b.description,
    unit: b.unit,
    effectiveQty: b.effectiveQty,
    unitCost: b.unitCost,
  }));
}

export function sumBreakdown(parts: {
  materials: number;
  labor: number;
  extras: number;
}): CostBreakdown {
  return {
    materials: round2(parts.materials),
    labor: round2(parts.labor),
    extras: round2(parts.extras),
    total: round2(parts.materials + parts.labor + parts.extras),
  };
}

// ─── Listado y KPIs ─────────────────────────────────────────────────────────

export interface ListProduccionWorkOrdersCommand {
  applicationSlug: string;
  page: number;
  limit: number;
  search?: string;
  statuses?: ProduccionWorkOrderStatus[];
  stageKey?: string;
  kind?: ProduccionWorkOrderKind;
  priority?: ProduccionWorkOrderPriority;
  assignedTo?: string;
  clientId?: string;
  overdue?: boolean;
}

export type ProduccionWorkOrderListItem = ProduccionWorkOrderListRow & {
  furnitureSummary: string;
  isOverdue: boolean;
  estimatedTotal: number;
  actualTotal: number;
  deviationTotal: number;
  actual: CostBreakdown;
  deviation: CostBreakdown;
};

@Injectable()
export class ListProduccionWorkOrdersUseCase {
  constructor(private readonly s: ProduccionWorkOrdersSupport) {}

  async execute(c: ListProduccionWorkOrdersCommand) {
    const { overdue, ...rest } = c;
    const { data, total } = await this.s.repo.list({
      ...rest,
      overdueBefore: overdue ? limaTodayIso() : undefined,
    });
    const inputs = await this.s.repo.findCostInputs(data.map((r) => r.id));
    const items: ProduccionWorkOrderListItem[] = data.map((r) => {
      const cost = workOrderCostSummary(
        r.estimated,
        inputs.get(r.id) ?? { consumptions: [], laborLogs: [], expenses: [] },
        '',
      );
      const first = r.firstLineDescription
        ? `${r.firstLineDescription} ×${r.firstLineQuantity ?? 1}`
        : '';
      return {
        ...r,
        furnitureSummary:
          r.linesCount > 1 ? `${first} (+${r.linesCount - 1})` : first,
        isOverdue: isWorkOrderOverdue(r.status, r.dueAt, r.scheduledEnd),
        actual: cost.actual,
        deviation: cost.deviation,
        estimatedTotal: r.estimated.total,
        actualTotal: cost.actual.total,
        deviationTotal: cost.deviation.total,
      };
    });
    return { data: items, total, page: c.page, limit: c.limit };
  }
}

@Injectable()
export class GetProduccionWorkOrderStatsUseCase {
  constructor(private readonly s: ProduccionWorkOrdersSupport) {}

  async execute(applicationSlug: string = SLUG) {
    const todayIso = limaTodayIso();
    const data = await this.s.repo.getStatsData(applicationSlug, {
      todayIso,
      monthStartIso: `${todayIso.slice(0, 7)}-01`,
      sinceIso: addDaysToIsoDate(todayIso, -90),
    });
    const inputs = await this.s.repo.findCostInputs(
      data.recentCompleted.map((r) => r.id),
    );
    const pcts = data.recentCompleted.flatMap((r) => {
      const sum = workOrderCostSummary(
        r.estimated,
        inputs.get(r.id) ?? { consumptions: [], laborLogs: [], expenses: [] },
        '',
      );
      return sum.deviationPercent === null ? [] : [sum.deviationPercent];
    });
    // Errores de configuración se propagan; una etapa sin etiqueta usa su clave.
    const appId = await this.s.appId();
    const labels = new Map(
      (await resolveWorkOrderStages(this.s.config, appId)).map((st) => [
        st.stageKey,
        st.label,
      ]),
    );
    const counts = new Map(data.byStage.map((b) => [b.stageKey, b.count]));
    const keys = [...new Set([...labels.keys(), ...counts.keys()])];
    return {
      total: data.total,
      pending: data.pending,
      inProgress: data.inProgress,
      completed: data.completed,
      active: data.pending + data.inProgress,
      overdue: data.overdue,
      completedThisMonth: data.completedThisMonth,
      avgDeviationPercent: pcts.length
        ? round2(pcts.reduce((a, b) => a + b, 0) / pcts.length)
        : null,
      byStage: keys.map((k) => ({
        stageKey: k,
        label: labels.get(k) ?? k,
        count: counts.get(k) ?? 0,
      })),
    };
  }
}

@Injectable()
export class GetProduccionWorkOrderByIdUseCase {
  constructor(private readonly s: ProduccionWorkOrdersSupport) {}

  async execute(id: string, applicationSlug: string = SLUG) {
    return this.s.detail(await this.s.getOrFail(id, applicationSlug));
  }
}

@Injectable()
export class GetProduccionWorkOrderCostSummaryUseCase {
  constructor(private readonly s: ProduccionWorkOrdersSupport) {}

  async execute(id: string, applicationSlug: string = SLUG) {
    const r = await this.s.getOrFail(id, applicationSlug);
    return workOrderCostSummary(
      r.estimated,
      r,
      await this.s.baseCurrency(r.applicationId),
    );
  }
}

// ─── OT de stock ────────────────────────────────────────────────────────────

export interface CreateProduccionStockWorkOrderCommand {
  furnitureId: string;
  quantity: number;
  scheduledStart?: string | null;
  scheduledEnd?: string | null;
  dueAt?: string | null;
  priority?: ProduccionWorkOrderPriority | null;
  assignedTo?: string | null;
  notes?: string | null;
}

@Injectable()
export class CreateProduccionWorkOrderUseCase {
  constructor(private readonly s: ProduccionWorkOrdersSupport) {}

  async execute(
    applicationSlug: string,
    c: CreateProduccionStockWorkOrderCommand,
  ) {
    assertProduccion(applicationSlug);
    const quantity = positive(c.quantity, 'cantidad');
    const appId = await this.s.appId();
    const [furniture] = await this.s.repo.findFurniture(appId, [c.furnitureId]);
    if (!furniture) throw new BadRequestException('Mueble no encontrado');
    if (furniture.isCustom)
      throw new BadRequestException(
        'La OT de stock solo admite muebles de catálogo (no fichas a medida)',
      );
    const inputs = await this.s.costing.getCostingInputs(furniture.id, SLUG);
    if (!inputs) throw new BadRequestException('Mueble no encontrado');
    const unit = computeFurnitureCosting(inputs, {}).breakdown;
    const prefix = await seriesPrefix(
      this.s.config,
      appId,
      PRODUCCION_NUMBERING_SERIES_KEYS.WORK_ORDER,
      'OT',
    );
    const code = await allocateProduccionCode(
      this.s.config,
      appId,
      PRODUCCION_NUMBERING_SERIES_KEYS.WORK_ORDER,
      prefix,
      'STOCK',
      (x) => this.s.repo.codeExists(appId, x),
    );
    const id = await this.s.repo.create({
      applicationId: appId,
      code,
      kind: 'STOCK',
      clientId: null,
      orderId: null,
      priority: c.priority ?? 'NORMAL',
      assignedTo: text(c.assignedTo),
      scheduledStart: c.scheduledStart ?? null,
      scheduledEnd: c.scheduledEnd ?? null,
      dueAt: c.dueAt ?? c.scheduledEnd ?? null,
      notes: text(c.notes),
      estimated: {
        materials: round2(unit.materials * quantity),
        labor: round2(unit.labor * quantity),
        extras: round2(unit.extras * quantity),
      },
      lines: [
        {
          key: 'L0',
          orderLineId: null,
          furnitureId: furniture.id,
          description: furniture.name,
          quantity: round4(quantity),
          notes: null,
        },
      ],
      materialLines: buildWorkOrderMaterialLines([
        { lineKey: 'L0', quantity, bom: workOrderBomLines(inputs) },
      ]),
      stages: await resolveWorkOrderStages(this.s.config, appId),
    });
    return this.s.detailById(id);
  }
}

// ─── Cabecera, inicio, etapas ───────────────────────────────────────────────

export interface UpdateProduccionWorkOrderCommand {
  priority?: ProduccionWorkOrderPriority | null;
  assignedTo?: string | null;
  scheduledStart?: string | null;
  scheduledEnd?: string | null;
  dueAt?: string | null;
  notes?: string | null;
}

@Injectable()
export class UpdateProduccionWorkOrderUseCase {
  constructor(private readonly s: ProduccionWorkOrdersSupport) {}

  async execute(
    id: string,
    applicationSlug: string,
    c: UpdateProduccionWorkOrderCommand,
  ) {
    const r = await this.s.getOrFail(id, applicationSlug);
    assertOpen(r);
    await this.s.repo.updateHeader(id, {
      ...(c.priority ? { priority: c.priority } : {}),
      ...(c.assignedTo !== undefined ? { assignedTo: text(c.assignedTo) } : {}),
      ...(c.scheduledStart !== undefined
        ? { scheduledStart: c.scheduledStart }
        : {}),
      ...(c.scheduledEnd !== undefined ? { scheduledEnd: c.scheduledEnd } : {}),
      ...(c.dueAt !== undefined ? { dueAt: c.dueAt } : {}),
      ...(c.notes !== undefined ? { notes: text(c.notes) } : {}),
    });
    return this.s.detailById(id);
  }
}

@Injectable()
export class StartProduccionWorkOrderUseCase {
  constructor(private readonly s: ProduccionWorkOrdersSupport) {}

  async execute(id: string, applicationSlug: string) {
    const r = await this.s.getOrFail(id, applicationSlug);
    if (r.status !== 'PENDING')
      throw new ConflictException('Solo una OT pendiente puede iniciarse');
    const first = [...r.stages]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .find((st) => st.status === 'PENDING');
    await this.s.repo.start(id, first?.id ?? null, new Date());
    return this.s.detailById(id);
  }
}

export interface UpdateProduccionWorkOrderStageCommand {
  status?: ProduccionWorkOrderStageStatus | null;
  assignee?: string | null;
  notes?: string | null;
  /** Compatibilidad: equivale a status DONE. */
  markDone?: boolean | null;
}

@Injectable()
export class UpdateProduccionWorkOrderStageUseCase {
  constructor(private readonly s: ProduccionWorkOrdersSupport) {}

  async execute(
    id: string,
    stageId: string,
    applicationSlug: string,
    c: UpdateProduccionWorkOrderStageCommand,
  ) {
    const r = await this.s.getOrFail(id, applicationSlug);
    assertOpen(r);
    if (!r.stages.some((st) => st.id === stageId))
      throw new NotFoundException('Etapa no encontrada');
    const status = c.markDone ? 'DONE' : (c.status ?? undefined);
    const plan = planStageUpdate(
      r.stages,
      stageId,
      {
        status,
        ...(c.assignee !== undefined ? { assignee: text(c.assignee) } : {}),
        ...(c.notes !== undefined ? { notes: text(c.notes) } : {}),
      },
      r.status,
      new Date(),
    );
    await this.s.repo.updateStages(id, plan.patches);
    return this.s.detailById(id);
  }
}

// ─── Cerrar / cancelar / eliminar ───────────────────────────────────────────

export const WORK_ORDER_STOCK_SINGLE_LINE_MESSAGE =
  'La OT de stock debe tener un solo mueble';

@Injectable()
export class CloseProduccionWorkOrderUseCase {
  constructor(private readonly s: ProduccionWorkOrdersSupport) {}

  async execute(
    id: string,
    applicationSlug: string,
    c: { producedQty?: number | null } = {},
  ) {
    const r = await this.s.getOrFail(id, applicationSlug);
    if (r.status !== 'IN_PROGRESS')
      throw new ConflictException('Solo una OT en proceso puede cerrarse');
    if (!r.stages.length || r.stages.some((st) => st.status !== 'DONE'))
      throw new ConflictException(WORK_ORDER_STAGES_PENDING_MESSAGE);
    if (c.producedQty != null && r.kind !== 'STOCK')
      throw new BadRequestException(
        'La cantidad producida solo se indica al cerrar una OT de stock',
      );
    // Datos legados: una OT de stock con 0 o varias líneas no sabe qué mueble sumar.
    if (r.kind === 'STOCK' && r.lines.length !== 1)
      throw new BadRequestException(WORK_ORDER_STOCK_SINGLE_LINE_MESSAGE);
    const producedQty =
      c.producedQty == null
        ? null
        : positive(c.producedQty, 'cantidad producida');
    const result = await this.s.repo.close(id, {
      producedQty,
      now: new Date(),
    });
    const workOrder = await this.s.detailById(id);
    return {
      workOrder,
      costSummary: workOrder.costSummary,
      finishedStock: result.finishedStock,
    };
  }
}

@Injectable()
export class CancelProduccionWorkOrderUseCase {
  constructor(private readonly s: ProduccionWorkOrdersSupport) {}

  async execute(id: string, applicationSlug: string) {
    const r = await this.s.getOrFail(id, applicationSlug);
    if (!isOpen(r.status))
      throw new ConflictException(
        'Solo se cancela una OT pendiente o en proceso',
      );
    await this.s.repo.cancel(id);
    return {
      workOrder: await this.s.detailById(id),
      hasConsumptions: hasNetConsumptions(r.consumptions),
      orderId: r.orderId,
    };
  }
}

@Injectable()
export class DeleteProduccionWorkOrderUseCase {
  constructor(private readonly s: ProduccionWorkOrdersSupport) {}

  async execute(id: string, applicationSlug: string) {
    const r = await this.s.getOrFail(id, applicationSlug);
    if (r.status !== 'PENDING')
      throw new ConflictException('Solo se pueden eliminar OT pendientes');
    await this.s.repo.delete(id);
  }
}

// ─── Lista de materiales de la OT ───────────────────────────────────────────

export interface ProduccionWorkOrderMaterialLineCommand {
  materialId?: string | null;
  description?: string | null;
  unit?: string | null;
  plannedQty?: number | null;
  estUnitCost?: number | null;
}

@Injectable()
export class ProduccionWorkOrderMaterialLinesUseCases {
  constructor(private readonly s: ProduccionWorkOrdersSupport) {}

  private async material(appId: string, materialId: string) {
    const [m] = await this.s.repo.findMaterials(appId, [materialId]);
    if (!m) throw new BadRequestException('Material no encontrado');
    return m;
  }

  async add(
    id: string,
    applicationSlug: string,
    c: ProduccionWorkOrderMaterialLineCommand,
  ) {
    const r = await this.s.getOrFail(id, applicationSlug);
    assertOpen(r);
    const plannedQty = round4(positive(c.plannedQty, 'cantidad planificada'));
    const materialId = text(c.materialId);
    let write: ProduccionWorkOrderMaterialLineWrite;
    if (materialId) {
      const m = await this.material(r.applicationId, materialId);
      write = {
        materialId,
        description: text(c.description) ?? m.name,
        unit: text(c.unit) ?? m.unit,
        plannedQty,
        estUnitCost: round4(c.estUnitCost ?? m.avgUnitCost),
      };
    } else {
      const description = text(c.description);
      if (!description)
        throw new BadRequestException(
          'Indica la descripción del material (o elige uno del almacén)',
        );
      write = {
        materialId: null,
        description,
        unit: text(c.unit) ?? 'und',
        plannedQty,
        estUnitCost: round4(c.estUnitCost ?? 0),
      };
    }
    await this.s.repo.addMaterialLine(id, write);
    return this.s.detailById(id);
  }

  async update(
    id: string,
    lineId: string,
    applicationSlug: string,
    c: ProduccionWorkOrderMaterialLineCommand,
  ) {
    const r = await this.s.getOrFail(id, applicationSlug);
    assertOpen(r);
    const line = r.materialLines.find((l) => l.id === lineId);
    if (!line) throw new NotFoundException('Línea de material no encontrada');
    const consumed =
      allocateConsumedToLines(r.materialLines, r.consumptions).get(lineId) ?? 0;
    const patch: Partial<ProduccionWorkOrderMaterialLineWrite> = {};
    if (c.materialId !== undefined) {
      const materialId = text(c.materialId);
      if (materialId !== line.materialId) {
        if (consumed > 0)
          throw new BadRequestException(
            'No se puede cambiar el material de una línea con consumos',
          );
        if (materialId) {
          const m = await this.material(r.applicationId, materialId);
          patch.description = m.name;
          patch.unit = m.unit;
          patch.estUnitCost = round4(m.avgUnitCost);
        }
        patch.materialId = materialId;
      }
    }
    if (c.description !== undefined) {
      const d = text(c.description);
      if (!d) throw new BadRequestException('La descripción es obligatoria');
      patch.description = d;
    }
    if (c.unit !== undefined && text(c.unit)) patch.unit = text(c.unit)!;
    if (c.estUnitCost != null) {
      if (c.estUnitCost < 0)
        throw new BadRequestException(
          'El costo estimado no puede ser negativo',
        );
      patch.estUnitCost = round4(c.estUnitCost);
    }
    if (c.plannedQty !== undefined) {
      const q = round4(positive(c.plannedQty, 'cantidad planificada'));
      if (q < consumed)
        throw new BadRequestException(
          `No se puede planificar menos de lo ya consumido (${consumed} ${line.unit})`,
        );
      patch.plannedQty = q;
    }
    await this.s.repo.updateMaterialLine(id, lineId, patch);
    return this.s.detailById(id);
  }

  async delete(id: string, lineId: string, applicationSlug: string) {
    const r = await this.s.getOrFail(id, applicationSlug);
    assertOpen(r);
    if (!r.materialLines.some((l) => l.id === lineId))
      throw new NotFoundException('Línea de material no encontrada');
    const consumed =
      allocateConsumedToLines(r.materialLines, r.consumptions).get(lineId) ?? 0;
    if (consumed > 0)
      throw new ConflictException(
        'La línea tiene consumos: devuelve el material antes de quitarla',
      );
    await this.s.repo.deleteMaterialLine(id, lineId);
    return this.s.detailById(id);
  }
}

// ─── Consumo, propuesta y devolución ────────────────────────────────────────

@Injectable()
export class ProposeProduccionWorkOrderConsumptionUseCase {
  constructor(private readonly s: ProduccionWorkOrdersSupport) {}

  async execute(id: string, applicationSlug: string = SLUG) {
    const r = await this.s.getOrFail(id, applicationSlug);
    const ids = [
      ...new Set(
        r.materialLines.flatMap((l) => (l.materialId ? [l.materialId] : [])),
      ),
    ];
    const [materials, committed] = await Promise.all([
      this.s.repo.findMaterials(r.applicationId, ids),
      this.s.repo.committedByMaterial(ids, r.id),
    ]);
    const available = new Map(
      materials.map((m) => [
        m.id,
        round4(m.currentStock - (committed.get(m.id) ?? 0)),
      ]),
    );
    return {
      workOrderId: r.id,
      status: r.status,
      canConsume: r.status === 'IN_PROGRESS',
      lines: proposeConsumption(r.materialLines, r.consumptions, available),
    };
  }
}

export interface ProduccionWorkOrderStockCommand {
  items: {
    materialLineId?: string | null;
    materialId?: string | null;
    quantity: number;
    notes?: string | null;
  }[];
  notes?: string | null;
}

@Injectable()
export class ConsumeProduccionWorkOrderMaterialsUseCase {
  constructor(private readonly s: ProduccionWorkOrdersSupport) {}

  async execute(
    id: string,
    applicationSlug: string,
    c: ProduccionWorkOrderStockCommand,
  ) {
    const r = await this.s.getOrFail(id, applicationSlug);
    assertInProgress(r);
    if (!c.items?.length)
      throw new BadRequestException('Indica los materiales a consumir');
    const items: ProduccionWorkOrderStockItem[] = c.items.map((it) => {
      let materialId = text(it.materialId);
      if (it.materialLineId) {
        const line = r.materialLines.find((l) => l.id === it.materialLineId);
        if (!line)
          throw new BadRequestException('Línea de material no encontrada');
        if (!line.materialId)
          throw new BadRequestException(
            `«${line.description}» no está vinculado al almacén: no se puede consumir`,
          );
        if (materialId && materialId !== line.materialId)
          throw new BadRequestException(
            'El material no corresponde a la línea indicada',
          );
        materialId = line.materialId;
      }
      if (!materialId) throw new BadRequestException('Indica el material');
      return {
        materialId,
        quantity: round4(positive(it.quantity, 'cantidad')),
        notes: text(it.notes) ?? text(c.notes),
      };
    });
    const { consumptionIds, warnings } = await this.s.repo.consume(id, items);
    const workOrder = await this.s.detailById(id);
    const created = new Set(consumptionIds);
    return {
      workOrder,
      consumptions: workOrder.consumptions.filter((x) => created.has(x.id)),
      warnings,
    };
  }
}

@Injectable()
export class ReturnProduccionWorkOrderMaterialsUseCase {
  constructor(private readonly s: ProduccionWorkOrdersSupport) {}

  async execute(
    id: string,
    applicationSlug: string,
    c: ProduccionWorkOrderStockCommand,
  ) {
    const r = await this.s.getOrFail(id, applicationSlug);
    if (!['IN_PROGRESS', 'CANCELLED'].includes(r.status))
      throw new ConflictException(
        'Solo se devuelven materiales de una OT en proceso o cancelada',
      );
    if (!c.items?.length)
      throw new BadRequestException('Indica los materiales a devolver');
    const net = netConsumedByMaterial(r.consumptions);
    const requested = new Map<string, number>();
    const items: ProduccionWorkOrderStockItem[] = c.items.map((it) => {
      const materialId = text(it.materialId);
      if (!materialId) throw new BadRequestException('Indica el material');
      const quantity = round4(positive(it.quantity, 'cantidad'));
      requested.set(
        materialId,
        round4((requested.get(materialId) ?? 0) + quantity),
      );
      return { materialId, quantity, notes: text(it.notes) ?? text(c.notes) };
    });
    for (const [materialId, qty] of requested) {
      const available = net.get(materialId)?.netQty ?? 0;
      if (qty > available) {
        const name =
          r.consumptions.find((x) => x.materialId === materialId)
            ?.materialName ?? 'el material';
        throw new BadRequestException(
          `No se puede devolver más de lo consumido de ${name} (${available})`,
        );
      }
    }
    const { consumptionIds } = await this.s.repo.returnMaterials(id, items);
    const workOrder = await this.s.detailById(id);
    const created = new Set(consumptionIds);
    return {
      workOrder,
      returns: workOrder.consumptions.filter((x) => created.has(x.id)),
    };
  }
}

// ─── Horas ──────────────────────────────────────────────────────────────────

export interface ProduccionWorkOrderLaborLogCommand {
  stageId?: string | null;
  laborRateId?: string | null;
  workerName?: string | null;
  workedAt?: string | null;
  hours?: number | null;
  hourlyRate?: number | null;
  notes?: string | null;
}

@Injectable()
export class ProduccionWorkOrderLaborLogsUseCases {
  constructor(private readonly s: ProduccionWorkOrdersSupport) {}

  async list(id: string, applicationSlug: string = SLUG) {
    return (await this.s.detail(await this.s.getOrFail(id, applicationSlug)))
      .laborLogs;
  }

  private assertStage(r: ProduccionWorkOrderRecord, stageId: string | null) {
    if (stageId && !r.stages.some((st) => st.id === stageId))
      throw new BadRequestException('Etapa no encontrada en la OT');
  }

  private async rateOf(appId: string, laborRateId: string) {
    const rate = await this.s.repo.findLaborRate(appId, laborRateId);
    if (!rate)
      throw new BadRequestException('Tarifa de mano de obra no encontrada');
    return rate;
  }

  async add(
    id: string,
    applicationSlug: string,
    c: ProduccionWorkOrderLaborLogCommand,
  ) {
    const r = await this.s.getOrFail(id, applicationSlug);
    assertInProgress(r);
    const stageId = text(c.stageId);
    this.assertStage(r, stageId);
    const laborRateId = text(c.laborRateId);
    let hourlyRate = c.hourlyRate ?? null;
    if (laborRateId) {
      const rate = await this.rateOf(r.applicationId, laborRateId);
      if (hourlyRate == null) hourlyRate = rate.hourlyRate;
    }
    if (hourlyRate == null)
      throw new BadRequestException(
        'Indica la tarifa por hora o elige una tarifa',
      );
    if (hourlyRate < 0)
      throw new BadRequestException('La tarifa por hora no puede ser negativa');
    const workerName = text(c.workerName);
    if (!workerName) throw new BadRequestException('Indica el trabajador');
    const write: ProduccionWorkOrderLaborLogWrite = {
      stageId,
      laborRateId,
      workerName,
      workedAt: c.workedAt ?? limaTodayIso(),
      hours: hoursOf(c.hours),
      hourlyRate: round2(hourlyRate),
      notes: text(c.notes),
    };
    await this.s.repo.addLaborLog(id, write);
    return this.s.detailById(id);
  }

  async update(
    id: string,
    logId: string,
    applicationSlug: string,
    c: ProduccionWorkOrderLaborLogCommand,
  ) {
    const r = await this.s.getOrFail(id, applicationSlug);
    assertInProgress(r);
    const log = r.laborLogs.find((l) => l.id === logId);
    if (!log) throw new NotFoundException('Registro de horas no encontrado');
    const patch: Partial<ProduccionWorkOrderLaborLogWrite> = {};
    if (c.stageId !== undefined) {
      patch.stageId = text(c.stageId);
      this.assertStage(r, patch.stageId);
    }
    if (c.laborRateId !== undefined) {
      patch.laborRateId = text(c.laborRateId);
      if (
        patch.laborRateId &&
        patch.laborRateId !== log.laborRateId &&
        c.hourlyRate == null
      )
        patch.hourlyRate = (
          await this.rateOf(r.applicationId, patch.laborRateId)
        ).hourlyRate;
      else if (patch.laborRateId)
        await this.rateOf(r.applicationId, patch.laborRateId);
    }
    if (c.hourlyRate != null) {
      if (c.hourlyRate < 0)
        throw new BadRequestException(
          'La tarifa por hora no puede ser negativa',
        );
      patch.hourlyRate = round2(c.hourlyRate);
    }
    if (c.workerName !== undefined) {
      const w = text(c.workerName);
      if (!w) throw new BadRequestException('Indica el trabajador');
      patch.workerName = w;
    }
    if (c.workedAt) patch.workedAt = c.workedAt;
    if (c.hours !== undefined) patch.hours = hoursOf(c.hours);
    if (c.notes !== undefined) patch.notes = text(c.notes);
    await this.s.repo.updateLaborLog(id, logId, patch);
    return this.s.detailById(id);
  }

  async delete(id: string, logId: string, applicationSlug: string) {
    const r = await this.s.getOrFail(id, applicationSlug);
    assertInProgress(r);
    if (!r.laborLogs.some((l) => l.id === logId))
      throw new NotFoundException('Registro de horas no encontrado');
    await this.s.repo.deleteLaborLog(id, logId);
    return this.s.detailById(id);
  }
}

// ─── Gastos ─────────────────────────────────────────────────────────────────

export interface ProduccionWorkOrderExpenseCommand {
  description?: string | null;
  amount?: number | null;
  currency?: string | null;
  exchangeRate?: number | null;
  incurredAt?: string | null;
  supplierId?: string | null;
  archivoId?: string | null;
}

@Injectable()
export class ProduccionWorkOrderExpensesUseCases {
  constructor(
    private readonly s: ProduccionWorkOrdersSupport,
    private readonly storage: FileStoragePort,
  ) {}

  async list(id: string, applicationSlug: string = SLUG) {
    return (await this.s.detail(await this.s.getOrFail(id, applicationSlug)))
      .expenses;
  }

  private async rate(
    appId: string,
    currency: string,
    exchangeRate: number | null | undefined,
  ): Promise<number | null> {
    const base = await this.s.baseCurrency(appId);
    if (currency === base) return null;
    if (
      exchangeRate == null ||
      !Number.isFinite(exchangeRate) ||
      exchangeRate <= 0
    )
      throw new BadRequestException(WORK_ORDER_RATE_REQUIRED_MESSAGE);
    return exchangeRate;
  }

  private async supplier(appId: string, supplierId: string | null) {
    if (supplierId && !(await this.s.repo.supplierExists(appId, supplierId)))
      throw new BadRequestException('Proveedor no encontrado');
  }

  async add(
    id: string,
    applicationSlug: string,
    c: ProduccionWorkOrderExpenseCommand,
  ) {
    const r = await this.s.getOrFail(id, applicationSlug);
    assertInProgress(r);
    const description = text(c.description);
    if (!description)
      throw new BadRequestException('Indica la descripción del gasto');
    const currency =
      parseCurrency(c.currency) ?? (await this.s.baseCurrency(r.applicationId));
    const supplierId = text(c.supplierId);
    await this.supplier(r.applicationId, supplierId);
    const archivoId = text(c.archivoId);
    if (archivoId) await assertProduccionArchivo(this.storage, archivoId);
    const write: ProduccionWorkOrderExpenseWrite = {
      description,
      amount: round2(positive(c.amount, 'monto')),
      currency,
      exchangeRate: await this.rate(r.applicationId, currency, c.exchangeRate),
      incurredAt: c.incurredAt ?? limaTodayIso(),
      supplierId,
      archivoId,
    };
    await this.s.repo.addExpense(id, write);
    return this.s.detailById(id);
  }

  async update(
    id: string,
    expenseId: string,
    applicationSlug: string,
    c: ProduccionWorkOrderExpenseCommand,
  ) {
    const r = await this.s.getOrFail(id, applicationSlug);
    assertInProgress(r);
    const exp = r.expenses.find((e) => e.id === expenseId);
    if (!exp) throw new NotFoundException('Gasto no encontrado');
    const patch: Partial<ProduccionWorkOrderExpenseWrite> = {};
    if (c.description !== undefined) {
      const d = text(c.description);
      if (!d) throw new BadRequestException('Indica la descripción del gasto');
      patch.description = d;
    }
    if (c.amount !== undefined)
      patch.amount = round2(positive(c.amount, 'monto'));
    if (c.currency !== undefined || c.exchangeRate !== undefined) {
      const currency = parseCurrency(c.currency) ?? exp.currency;
      patch.currency = currency;
      patch.exchangeRate = await this.rate(
        r.applicationId,
        currency,
        c.exchangeRate !== undefined ? c.exchangeRate : exp.exchangeRate,
      );
    }
    if (c.incurredAt) patch.incurredAt = c.incurredAt;
    if (c.supplierId !== undefined) {
      patch.supplierId = text(c.supplierId);
      await this.supplier(r.applicationId, patch.supplierId);
    }
    if (c.archivoId !== undefined) {
      patch.archivoId = text(c.archivoId);
      if (patch.archivoId && patch.archivoId !== exp.archivoId)
        await assertProduccionArchivo(this.storage, patch.archivoId);
    }
    await this.s.repo.updateExpense(id, expenseId, patch);
    return this.s.detailById(id);
  }

  async delete(id: string, expenseId: string, applicationSlug: string) {
    const r = await this.s.getOrFail(id, applicationSlug);
    assertInProgress(r);
    if (!r.expenses.some((e) => e.id === expenseId))
      throw new NotFoundException('Gasto no encontrado');
    await this.s.repo.deleteExpense(id, expenseId);
    return this.s.detailById(id);
  }
}
