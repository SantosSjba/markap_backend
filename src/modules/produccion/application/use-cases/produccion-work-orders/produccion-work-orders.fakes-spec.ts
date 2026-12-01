/**
 * Repositorio falso de OT para los specs (sin BD). Reproduce las guardas de escritura del
 * repositorio Prisma (estado de la OT, vínculo con el pedido, stock y promedio).
 * El nombre termina en `-spec.ts`: jest no lo trata como suite y el build lo excluye.
 */
import { BadRequestException, ConflictException } from '@nestjs/common';
import { computeWorkOrderCost } from '../../../domain/costing/work-order-cost.calculator';
import { computeCommittedByMaterial } from '../../../domain/inventory/committed-stock';
import { planStockMovement } from '../../../domain/inventory/stock-ledger';
import type {
  ProduccionWorkOrderCloseResult,
  ProduccionWorkOrderCostInputs,
  ProduccionWorkOrderCreateWrite,
  ProduccionWorkOrderExpenseWrite,
  ProduccionWorkOrderHeaderPatch,
  ProduccionWorkOrderLaborLogWrite,
  ProduccionWorkOrderListQuery,
  ProduccionWorkOrderListRow,
  ProduccionWorkOrderMaterial,
  ProduccionWorkOrderMaterialLineWrite,
  ProduccionWorkOrderRecord,
  ProduccionWorkOrderRepository,
  ProduccionWorkOrderStockItem,
} from '../../../domain/repositories/produccion-work-order.repository';
import { isoDatePart } from '../../../domain/sales/quotation-rules';
import { round2, round4 } from '../../../domain/utils/round';
import {
  finishedStockAfterClose,
  materialLineLimitError,
  stageProgress,
  netConsumedByMaterial,
  WORK_ORDER_NOT_IN_PROGRESS_MESSAGE,
  WORK_ORDER_NOT_OPEN_MESSAGE,
  WORK_ORDER_STAGES_PENDING_MESSAGE,
  type WorkOrderStagePatch,
} from '../../../domain/work-orders/work-order-rules';
import type { FakeOrderRepo } from '../produccion-sales/produccion-sales.fakes-spec';

const iso = (d: string | Date | null | undefined): string | null =>
  d == null ? null : typeof d === 'string' ? d : d.toISOString();

export class FakeWorkOrderRepo implements ProduccionWorkOrderRepository {
  records = new Map<string, ProduccionWorkOrderRecord>();
  materials = new Map<string, ProduccionWorkOrderMaterial>();
  movements: {
    materialId: string;
    movementType: string;
    sourceType: string;
    sourceId: string;
    quantity: number;
    unitCost: number;
    totalCost: number;
  }[] = [];
  laborRates = new Map<
    string,
    { id: string; name: string; hourlyRate: number }
  >();
  suppliers = new Set<string>();
  lastList?: ProduccionWorkOrderListQuery;
  private seq = 0;

  constructor(private readonly orders: FakeOrderRepo) {}

  private nextId(prefix: string) {
    this.seq += 1;
    return `${prefix}${this.seq}`;
  }

  private get(id: string) {
    const r = this.records.get(id);
    if (!r) throw new Error(`wo ${id} not found`);
    return r;
  }

  private guardOpen(id: string) {
    const r = this.get(id);
    if (!['PENDING', 'IN_PROGRESS'].includes(r.status))
      throw new ConflictException(WORK_ORDER_NOT_OPEN_MESSAGE);
    return r;
  }

  private guardInProgress(id: string) {
    const r = this.get(id);
    if (r.status !== 'IN_PROGRESS')
      throw new ConflictException(WORK_ORDER_NOT_IN_PROGRESS_MESSAGE);
    return r;
  }

  list(query: ProduccionWorkOrderListQuery) {
    this.lastList = query;
    const data: ProduccionWorkOrderListRow[] = [...this.records.values()]
      .filter(
        (r) => !query.statuses?.length || query.statuses.includes(r.status),
      )
      .filter((r) => !query.kind || r.kind === query.kind)
      .map((r) => ({
        id: r.id,
        code: r.code,
        legacyCode: r.legacyCode,
        kind: r.kind,
        status: r.status,
        priority: r.priority,
        clientId: r.clientId,
        clientName: r.clientName,
        orderId: r.orderId,
        orderCode: r.orderCode,
        currentStageKey: r.currentStageKey,
        currentStageLabel:
          r.stages.find((s) => s.stageKey === r.currentStageKey)?.label ?? null,
        progressPercent: r.progressPercent,
        assignedTo: r.assignedTo,
        scheduledStart: r.scheduledStart,
        scheduledEnd: r.scheduledEnd,
        dueAt: r.dueAt,
        completedAt: r.completedAt,
        firstLineDescription: r.lines[0]?.description ?? null,
        firstLineQuantity: r.lines[0]?.quantity ?? null,
        linesCount: r.lines.length,
        estimated: r.estimated,
        updatedAt: r.updatedAt,
      }));
    return Promise.resolve({ data, total: data.length });
  }

  findCostInputs(ids: string[]) {
    const out = new Map<string, ProduccionWorkOrderCostInputs>();
    for (const id of ids) {
      const r = this.records.get(id);
      if (r)
        out.set(id, {
          consumptions: r.consumptions,
          laborLogs: r.laborLogs,
          expenses: r.expenses,
        });
    }
    return Promise.resolve(out);
  }

  getStatsData(
    _slug: string,
    range: { todayIso: string; monthStartIso: string; sinceIso: string },
  ) {
    const rows = [...this.records.values()];
    const open = rows.filter((r) =>
      ['PENDING', 'IN_PROGRESS'].includes(r.status),
    );
    const completed = rows.filter((r) => r.status === 'COMPLETED');
    const byStage = new Map<string, number>();
    for (const r of rows.filter((x) => x.status === 'IN_PROGRESS'))
      if (r.currentStageKey)
        byStage.set(
          r.currentStageKey,
          (byStage.get(r.currentStageKey) ?? 0) + 1,
        );
    return Promise.resolve({
      total: rows.length,
      pending: rows.filter((r) => r.status === 'PENDING').length,
      inProgress: rows.filter((r) => r.status === 'IN_PROGRESS').length,
      completed: completed.length,
      overdue: open.filter((r) => {
        const d = isoDatePart(r.dueAt ?? r.scheduledEnd);
        return d !== null && d < range.todayIso;
      }).length,
      completedThisMonth: completed.filter(
        (r) => (isoDatePart(r.completedAt) ?? '') >= range.monthStartIso,
      ).length,
      byStage: [...byStage.entries()].map(([stageKey, count]) => ({
        stageKey,
        count,
      })),
      recentCompleted: completed
        .filter((r) => (isoDatePart(r.completedAt) ?? '') >= range.sinceIso)
        .map((r) => ({ id: r.id, estimated: r.estimated })),
    });
  }

  findRecord(id: string) {
    const r = this.records.get(id);
    return Promise.resolve(r ? structuredClone(r) : null);
  }

  codeExists(_app: string, code: string) {
    return Promise.resolve(
      [...this.records.values()].some((r) => r.code === code),
    );
  }

  findFurniture(_app: string, ids: string[]) {
    return Promise.resolve(
      ids.flatMap((id) => {
        const f = this.orders.furniture.get(id);
        return f
          ? [
              {
                id: f.id,
                code: f.code,
                name: f.name,
                isCustom: f.isCustom,
                finishedStockQty: f.finishedStockQty,
                finishedStockAvgCost: f.finishedStockAvgCost,
              },
            ]
          : [];
      }),
    );
  }

  findMaterials(_app: string, ids: string[]) {
    return Promise.resolve(
      ids.flatMap((id) => {
        const m = this.materials.get(id);
        return m ? [{ ...m }] : [];
      }),
    );
  }

  findLaborRate(_app: string, id: string) {
    return Promise.resolve(this.laborRates.get(id) ?? null);
  }

  supplierExists(_app: string, id: string) {
    return Promise.resolve(this.suppliers.has(id));
  }

  committedByMaterial(materialIds: string[], exclude: string | null) {
    const open = [...this.records.values()].filter(
      (r) => ['PENDING', 'IN_PROGRESS'].includes(r.status) && r.id !== exclude,
    );
    const map = computeCommittedByMaterial(
      open.flatMap((r) =>
        r.materialLines.flatMap((l) =>
          l.materialId && materialIds.includes(l.materialId)
            ? [
                {
                  workOrderId: r.id,
                  materialId: l.materialId,
                  plannedQty: l.plannedQty,
                },
              ]
            : [],
        ),
      ),
      open.flatMap((r) =>
        r.consumptions.map((c) => ({
          workOrderId: r.id,
          materialId: c.materialId,
          quantity: c.quantity,
        })),
      ),
    );
    return Promise.resolve(map);
  }

  create(w: ProduccionWorkOrderCreateWrite) {
    if ([...this.records.values()].some((r) => r.code === w.code))
      throw new ConflictException('Código de OT duplicado');
    const id = this.nextId('wo');
    let orderCode: string | null = null;
    let orderStatus: string | null = null;
    let clientName: string | null = null;
    if (w.orderId) {
      const o = this.orders.orders.get(w.orderId)!;
      if (o.status !== 'CONFIRMED' || o.workOrderId)
        throw new ConflictException(
          'Confirma el pedido antes de generar la OT (o ya tiene una OT)',
        );
      o.workOrderId = id;
      o.workOrderCode = w.code;
      o.workOrderStatus = 'PENDING';
      o.status = 'IN_PRODUCTION';
      orderCode = o.code;
      orderStatus = o.status;
      clientName = o.clientName;
    }
    const now = new Date().toISOString();
    const lineIds = new Map<string, string>();
    const lines = w.lines.map((l) => {
      const f = this.orders.furniture.get(l.furnitureId)!;
      const lid = this.nextId('wl');
      lineIds.set(l.key, lid);
      return {
        id: lid,
        orderLineId: l.orderLineId,
        furnitureId: l.furnitureId,
        furnitureCode: f.code,
        furnitureName: f.name,
        description: l.description,
        quantity: l.quantity,
        producedQty: 0,
        notes: l.notes,
      };
    });
    this.records.set(id, {
      id,
      applicationId: w.applicationId,
      code: w.code,
      legacyCode: null,
      kind: w.kind,
      status: 'PENDING',
      priority: w.priority,
      clientId: w.clientId,
      clientName,
      orderId: w.orderId,
      orderCode,
      orderStatus,
      assignedTo: w.assignedTo,
      scheduledStart: w.scheduledStart,
      scheduledEnd: w.scheduledEnd,
      dueAt: w.dueAt,
      startedAt: null,
      completedAt: null,
      closedAt: null,
      notes: w.notes,
      currentStageKey: w.stages[0]?.stageKey ?? null,
      progressPercent: 0,
      estimated: {
        ...w.estimated,
        total: round2(
          w.estimated.materials + w.estimated.labor + w.estimated.extras,
        ),
      },
      createdAt: now,
      updatedAt: now,
      lines,
      stages: w.stages.map((s) => ({
        id: this.nextId('st'),
        stageKey: s.stageKey,
        label: s.label,
        sortOrder: s.sortOrder,
        status: 'PENDING',
        assignee: null,
        startedAt: null,
        completedAt: null,
        notes: null,
      })),
      materialLines: w.materialLines.map((m) => ({
        id: this.nextId('ml'),
        workOrderLineId: m.lineKey ? (lineIds.get(m.lineKey) ?? null) : null,
        materialId: m.materialId,
        materialCode: m.materialId
          ? (this.materials.get(m.materialId)?.code ?? null)
          : null,
        description: m.description,
        unit: m.unit,
        plannedQty: m.plannedQty,
        estUnitCost: m.estUnitCost,
        sortOrder: m.sortOrder,
      })),
      consumptions: [],
      laborLogs: [],
      expenses: [],
    });
    return Promise.resolve(id);
  }

  updateHeader(id: string, patch: ProduccionWorkOrderHeaderPatch) {
    Object.assign(this.guardOpen(id), patch);
    return Promise.resolve();
  }

  start(id: string, firstStageId: string | null, now: Date) {
    const r = this.get(id);
    if (r.status !== 'PENDING')
      throw new ConflictException('Solo una OT pendiente puede iniciarse');
    r.status = 'IN_PROGRESS';
    r.startedAt = now.toISOString();
    const st = r.stages.find((s) => s.id === firstStageId);
    if (st) {
      st.status = 'IN_PROGRESS';
      st.startedAt = now.toISOString();
      r.currentStageKey = st.stageKey;
    }
    return Promise.resolve();
  }

  updateStages(id: string, patches: WorkOrderStagePatch[]) {
    const r = this.guardOpen(id);
    for (const p of patches) {
      const st = r.stages.find((s) => s.id === p.id)!;
      if (p.status) st.status = p.status;
      if (p.startedAt !== undefined) st.startedAt = iso(p.startedAt);
      if (p.completedAt !== undefined) st.completedAt = iso(p.completedAt);
      if (p.assignee !== undefined) st.assignee = p.assignee;
      if (p.notes !== undefined) st.notes = p.notes;
    }
    const progress = stageProgress(r.stages);
    r.progressPercent = progress.progressPercent;
    r.currentStageKey = progress.currentStageKey;
    return Promise.resolve();
  }

  addMaterialLine(id: string, w: ProduccionWorkOrderMaterialLineWrite) {
    const r = this.guardOpen(id);
    const lid = this.nextId('ml');
    r.materialLines.push({
      id: lid,
      workOrderLineId: null,
      materialCode: w.materialId
        ? (this.materials.get(w.materialId)?.code ?? null)
        : null,
      sortOrder: r.materialLines.length,
      ...w,
    });
    return Promise.resolve(lid);
  }

  updateMaterialLine(
    id: string,
    lineId: string,
    patch: Partial<ProduccionWorkOrderMaterialLineWrite>,
  ) {
    const r = this.guardOpen(id);
    if (patch.plannedQty !== undefined || patch.materialId !== undefined)
      this.assertLineLimit(r, lineId, {
        kind: 'update',
        plannedQty: patch.plannedQty,
        materialId: patch.materialId,
      });
    Object.assign(r.materialLines.find((l) => l.id === lineId)!, patch);
    return Promise.resolve();
  }

  deleteMaterialLine(id: string, lineId: string) {
    const r = this.guardOpen(id);
    this.assertLineLimit(r, lineId, { kind: 'delete' });
    r.materialLines = r.materialLines.filter((l) => l.id !== lineId);
    return Promise.resolve();
  }

  private assertLineLimit(
    r: ProduccionWorkOrderRecord,
    lineId: string,
    change: Parameters<typeof materialLineLimitError>[3],
  ) {
    const err = materialLineLimitError(
      r.materialLines,
      r.consumptions,
      lineId,
      change,
    );
    if (err)
      throw err.status === 409
        ? new ConflictException(err.message)
        : new BadRequestException(err.message);
  }

  consume(id: string, items: ProduccionWorkOrderStockItem[]) {
    const r = this.guardInProgress(id);
    const warnings: string[] = [];
    const consumptionIds: string[] = [];
    for (const it of items) {
      const m = this.materials.get(it.materialId);
      if (!m) throw new BadRequestException('Material no encontrado');
      const plan = planStockMovement({
        currentStock: m.currentStock,
        avgUnitCost: m.avgUnitCost,
        type: 'OUT',
        quantity: it.quantity,
        materialLabel: m.name,
      });
      if (plan.warning) warnings.push(plan.warning);
      m.currentStock = plan.stockAfter;
      this.movements.push({
        materialId: m.id,
        movementType: 'OUT',
        sourceType: 'WORK_ORDER',
        sourceId: id,
        quantity: plan.movementQty,
        unitCost: plan.unitCost,
        totalCost: plan.totalCost,
      });
      const cid = this.nextId('c');
      consumptionIds.push(cid);
      r.consumptions.push({
        id: cid,
        materialId: m.id,
        materialCode: m.code,
        materialName: m.name,
        unit: m.unit,
        quantity: it.quantity,
        unitCost: plan.unitCost,
        stockMovementId: `mv${this.movements.length}`,
        notes: it.notes,
        consumedAt: new Date().toISOString(),
      });
    }
    return Promise.resolve({ consumptionIds, warnings });
  }

  returnMaterials(id: string, items: ProduccionWorkOrderStockItem[]) {
    const r = this.get(id);
    if (!['IN_PROGRESS', 'CANCELLED'].includes(r.status))
      throw new ConflictException('Estado no admite devoluciones');
    const consumptionIds: string[] = [];
    for (const it of items) {
      const net = netConsumedByMaterial(r.consumptions).get(it.materialId);
      if (!net || it.quantity > net.netQty)
        throw new BadRequestException('Excede lo consumido');
      const m = this.materials.get(it.materialId)!;
      const plan = planStockMovement({
        currentStock: m.currentStock,
        avgUnitCost: m.avgUnitCost,
        type: 'IN',
        quantity: it.quantity,
        unitCostBase: net.avgUnitCost,
        materialLabel: m.name,
      });
      m.currentStock = plan.stockAfter;
      m.avgUnitCost = plan.avgAfter;
      this.movements.push({
        materialId: m.id,
        movementType: 'IN',
        sourceType: 'RETURN',
        sourceId: id,
        quantity: plan.movementQty,
        unitCost: plan.unitCost,
        totalCost: plan.totalCost,
      });
      const cid = this.nextId('c');
      consumptionIds.push(cid);
      r.consumptions.push({
        id: cid,
        materialId: m.id,
        materialCode: m.code,
        materialName: m.name,
        unit: m.unit,
        quantity: -it.quantity,
        unitCost: net.avgUnitCost,
        stockMovementId: `mv${this.movements.length}`,
        notes: it.notes,
        consumedAt: new Date().toISOString(),
      });
    }
    return Promise.resolve({ consumptionIds });
  }

  addLaborLog(id: string, w: ProduccionWorkOrderLaborLogWrite) {
    const r = this.guardInProgress(id);
    const lid = this.nextId('lg');
    r.laborLogs.push({ id: lid, ...w });
    return Promise.resolve(lid);
  }

  updateLaborLog(
    id: string,
    logId: string,
    patch: Partial<ProduccionWorkOrderLaborLogWrite>,
  ) {
    const r = this.guardInProgress(id);
    Object.assign(r.laborLogs.find((l) => l.id === logId)!, patch);
    return Promise.resolve();
  }

  deleteLaborLog(id: string, logId: string) {
    const r = this.guardInProgress(id);
    r.laborLogs = r.laborLogs.filter((l) => l.id !== logId);
    return Promise.resolve();
  }

  addExpense(id: string, w: ProduccionWorkOrderExpenseWrite) {
    const r = this.guardInProgress(id);
    const eid = this.nextId('ex');
    r.expenses.push({ id: eid, supplierName: null, ...w });
    return Promise.resolve(eid);
  }

  updateExpense(
    id: string,
    expenseId: string,
    patch: Partial<ProduccionWorkOrderExpenseWrite>,
  ) {
    const r = this.guardInProgress(id);
    Object.assign(r.expenses.find((e) => e.id === expenseId)!, patch);
    return Promise.resolve();
  }

  deleteExpense(id: string, expenseId: string) {
    const r = this.guardInProgress(id);
    r.expenses = r.expenses.filter((e) => e.id !== expenseId);
    return Promise.resolve();
  }

  close(id: string, input: { producedQty: number | null; now: Date }) {
    const r = this.get(id);
    if (r.status !== 'IN_PROGRESS')
      throw new ConflictException('Solo una OT en proceso puede cerrarse');
    if (r.stages.some((s) => s.status !== 'DONE'))
      throw new ConflictException(WORK_ORDER_STAGES_PENDING_MESSAGE);
    r.status = 'COMPLETED';
    r.completedAt = input.now.toISOString();
    r.closedAt = input.now.toISOString();
    r.progressPercent = 100;
    let finishedStock: ProduccionWorkOrderCloseResult['finishedStock'] = null;
    if (r.kind === 'ORDER' && r.orderId) {
      const o = this.orders.orders.get(r.orderId);
      if (o && o.status === 'IN_PRODUCTION') o.status = 'READY';
      for (const l of r.lines) l.producedQty = l.quantity;
    }
    if (r.kind === 'STOCK') {
      const line = r.lines[0];
      const producedQty = round4(input.producedQty ?? line.quantity);
      line.producedQty = producedQty;
      const actual = computeWorkOrderCost({
        estimated: r.estimated,
        consumptions: r.consumptions,
        laborLogs: r.laborLogs,
        expenses: r.expenses,
      }).actual;
      const f = this.orders.furniture.get(line.furnitureId)!;
      const next = finishedStockAfterClose(
        f.finishedStockQty,
        f.finishedStockAvgCost,
        producedQty,
        actual.total,
      );
      f.finishedStockQty = next.qty;
      f.finishedStockAvgCost = next.avgCost;
      finishedStock = {
        furnitureId: f.id,
        producedQty,
        qtyAfter: next.qty,
        avgCostAfter: next.avgCost,
        unitActualCost: next.unitActualCost,
      };
    }
    return Promise.resolve({ finishedStock });
  }

  private releaseOrder(r: ProduccionWorkOrderRecord) {
    if (!r.orderId) return;
    const o = this.orders.orders.get(r.orderId);
    // Solo un pedido en producción vuelve a CONFIRMED y se desvincula (para generar otra OT).
    if (o && o.workOrderId === r.id && o.status === 'IN_PRODUCTION') {
      o.workOrderId = null;
      o.workOrderCode = null;
      o.workOrderStatus = null;
      o.status = 'CONFIRMED';
      r.orderId = null;
    }
  }

  cancel(id: string) {
    const r = this.get(id);
    if (!['PENDING', 'IN_PROGRESS'].includes(r.status))
      throw new ConflictException('No se puede cancelar esta OT');
    r.status = 'CANCELLED';
    this.releaseOrder(r);
    return Promise.resolve();
  }

  delete(id: string) {
    const r = this.get(id);
    if (r.status !== 'PENDING')
      throw new ConflictException('Solo se pueden eliminar OT pendientes');
    this.releaseOrder(r);
    this.records.delete(id);
    return Promise.resolve();
  }
}
