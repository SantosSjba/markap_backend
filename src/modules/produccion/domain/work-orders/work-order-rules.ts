import { isoDatePart, limaTodayIso } from '../sales/quotation-rules';
import { round2, round4 } from '../utils/round';

export type WorkOrderStatus =
  | 'PENDING'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'CANCELLED';
export type WorkOrderStageStatus = 'PENDING' | 'IN_PROGRESS' | 'DONE';

export const WORK_ORDER_OPEN_STATUSES = ['PENDING', 'IN_PROGRESS'] as const;
export const WORK_ORDER_FINAL_STATUSES = ['COMPLETED', 'CANCELLED'] as const;

export const WORK_ORDER_NOT_FOUND_MESSAGE = 'Orden de trabajo no encontrada';
export const WORK_ORDER_NOT_IN_PROGRESS_MESSAGE =
  'La OT debe estar en proceso: inicia la OT para registrar consumos, horas o gastos';
export const WORK_ORDER_NOT_OPEN_MESSAGE = 'La OT ya está cerrada o cancelada';
export const WORK_ORDER_STAGES_PENDING_MESSAGE =
  'Completa todas las etapas antes de cerrar';
export const WORK_ORDER_RATE_REQUIRED_MESSAGE =
  'Indica el tipo de cambio del gasto';

/** Línea de BOM ya calculada (cantidad efectiva por unidad y costo unitario base). */
export interface WorkOrderBomLine {
  materialId: string | null;
  description: string;
  unit: string;
  effectiveQty: number;
  unitCost: number;
}

export interface WorkOrderMaterialLinePlan {
  lineKey: string;
  materialId: string | null;
  description: string;
  unit: string;
  plannedQty: number;
  estUnitCost: number;
  sortOrder: number;
}

/** Copia la BOM: plannedQty = round4(qty efectiva × cantidad de la línea de OT). */
export function buildWorkOrderMaterialLines(
  lines: { lineKey: string; quantity: number; bom: WorkOrderBomLine[] }[],
): WorkOrderMaterialLinePlan[] {
  const out: WorkOrderMaterialLinePlan[] = [];
  for (const l of lines) {
    for (const b of l.bom) {
      out.push({
        lineKey: l.lineKey,
        materialId: b.materialId,
        description: b.description,
        unit: b.unit,
        plannedQty: round4(b.effectiveQty * l.quantity),
        estUnitCost: round4(b.unitCost),
        sortOrder: out.length,
      });
    }
  }
  return out;
}

/** `PED-2026-QUISPE-0007` → `OT-2026-QUISPE-0007` (mismo año, parte y número). */
export function workOrderCodeFromOrderCode(
  orderCode: string,
  orderPrefix: string,
  workOrderPrefix: string,
): string {
  const code = orderCode.trim().toUpperCase();
  const prefix = `${orderPrefix.trim().toUpperCase()}-`;
  const rest = code.startsWith(prefix)
    ? code.slice(prefix.length)
    : code.includes('-')
      ? code.slice(code.indexOf('-') + 1)
      : code;
  return `${workOrderPrefix.trim().toUpperCase()}-${rest}`;
}

/** Código base libre o con sufijo `-B`, `-C`… si ya existe (segunda OT del pedido). */
export async function firstFreeWorkOrderCode(
  base: string,
  exists: (code: string) => Promise<boolean>,
): Promise<string> {
  if (!(await exists(base))) return base;
  for (let i = 1; i < 26; i++) {
    const code = `${base}-${String.fromCharCode(65 + i)}`;
    if (!(await exists(code))) return code;
  }
  throw new Error('No se pudo generar un código libre para la OT');
}

export function stageProgress(
  stages: { stageKey: string; status: string; sortOrder: number }[],
): { progressPercent: number; currentStageKey: string | null } {
  if (!stages.length) return { progressPercent: 0, currentStageKey: null };
  const sorted = [...stages].sort((a, b) => a.sortOrder - b.sortOrder);
  const done = sorted.filter((s) => s.status === 'DONE').length;
  const current = sorted.find((s) => s.status !== 'DONE');
  return {
    progressPercent: round2((done / sorted.length) * 100),
    currentStageKey: (current ?? sorted[sorted.length - 1]).stageKey,
  };
}

export interface WorkOrderStageState {
  id: string;
  stageKey: string;
  sortOrder: number;
  status: WorkOrderStageStatus;
  startedAt: string | null;
  completedAt: string | null;
}

export interface WorkOrderStagePatch {
  id: string;
  status?: WorkOrderStageStatus;
  startedAt?: Date | null;
  completedAt?: Date | null;
  assignee?: string | null;
  notes?: string | null;
}

/**
 * Cambio de etapa: fechas automáticas (inicio al pasar a IN_PROGRESS/DONE, fin al pasar a DONE,
 * se limpia el fin al reabrir). Al completar una etapa con la OT en proceso arranca la siguiente.
 */
export function planStageUpdate(
  stages: WorkOrderStageState[],
  stageId: string,
  change: {
    status?: WorkOrderStageStatus;
    assignee?: string | null;
    notes?: string | null;
  },
  workOrderStatus: string,
  now: Date,
): {
  patches: WorkOrderStagePatch[];
  progress: { progressPercent: number; currentStageKey: string | null };
} {
  const sorted = [...stages].sort((a, b) => a.sortOrder - b.sortOrder);
  const idx = sorted.findIndex((s) => s.id === stageId);
  if (idx < 0) throw new Error('Etapa no encontrada');
  const stage = sorted[idx];
  const patch: WorkOrderStagePatch = { id: stage.id };
  const next = new Map(sorted.map((s) => [s.id, s.status]));
  const extra: WorkOrderStagePatch[] = [];

  if (change.status && change.status !== stage.status) {
    patch.status = change.status;
    next.set(stage.id, change.status);
    if (change.status !== 'PENDING' && !stage.startedAt) patch.startedAt = now;
    if (change.status === 'DONE') patch.completedAt = now;
    else if (stage.completedAt) patch.completedAt = null;
    if (change.status === 'PENDING' && stage.startedAt) patch.startedAt = null;

    const following = sorted[idx + 1];
    if (
      change.status === 'DONE' &&
      workOrderStatus === 'IN_PROGRESS' &&
      following &&
      following.status === 'PENDING'
    ) {
      extra.push({
        id: following.id,
        status: 'IN_PROGRESS',
        ...(following.startedAt ? {} : { startedAt: now }),
      });
      next.set(following.id, 'IN_PROGRESS');
    }
  }
  if (change.assignee !== undefined) patch.assignee = change.assignee;
  if (change.notes !== undefined) patch.notes = change.notes;

  return {
    patches: [patch, ...extra],
    progress: stageProgress(
      sorted.map((s) => ({ ...s, status: next.get(s.id) ?? s.status })),
    ),
  };
}

/**
 * Reparte lo consumido (neto de devoluciones) de cada material entre las líneas de la OT con ese
 * material, en orden: llena cada línea hasta lo planificado y el exceso queda en la última.
 */
export function allocateConsumedToLines(
  lines: {
    id: string;
    materialId: string | null;
    plannedQty: number;
    sortOrder: number;
  }[],
  consumptions: { materialId: string; quantity: number }[],
): Map<string, number> {
  const remaining = new Map<string, number>();
  for (const c of consumptions)
    remaining.set(
      c.materialId,
      round4((remaining.get(c.materialId) ?? 0) + c.quantity),
    );
  const out = new Map<string, number>();
  const sorted = [...lines].sort((a, b) => a.sortOrder - b.sortOrder);
  const lastByMaterial = new Map<string, string>();
  for (const l of sorted)
    if (l.materialId) lastByMaterial.set(l.materialId, l.id);
  for (const l of sorted) {
    if (!l.materialId) {
      out.set(l.id, 0);
      continue;
    }
    const left = Math.max(0, remaining.get(l.materialId) ?? 0);
    const take =
      lastByMaterial.get(l.materialId) === l.id
        ? left
        : Math.min(left, l.plannedQty);
    out.set(l.id, round4(take));
    remaining.set(l.materialId, round4(left - take));
  }
  return out;
}

export interface ProposedConsumptionRow {
  materialLineId: string;
  materialId: string | null;
  description: string;
  unit: string;
  plannedQty: number;
  consumedQty: number;
  proposedQty: number;
  /** Stock del material − comprometido por otras OT; null si la línea no tiene material. */
  available: number | null;
  notConsumable: boolean;
}

export function proposeConsumption(
  lines: {
    id: string;
    materialId: string | null;
    description: string;
    unit: string;
    plannedQty: number;
    sortOrder: number;
  }[],
  consumptions: { materialId: string; quantity: number }[],
  availableByMaterial: Map<string, number>,
): ProposedConsumptionRow[] {
  const consumed = allocateConsumedToLines(lines, consumptions);
  return [...lines]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((l) => {
      const consumedQty = consumed.get(l.id) ?? 0;
      return {
        materialLineId: l.id,
        materialId: l.materialId,
        description: l.description,
        unit: l.unit,
        plannedQty: l.plannedQty,
        consumedQty,
        proposedQty: round4(Math.max(0, l.plannedQty - consumedQty)),
        available: l.materialId
          ? round4(availableByMaterial.get(l.materialId) ?? 0)
          : null,
        notConsumable: !l.materialId,
      };
    });
}

/**
 * Neto consumido por material (las devoluciones se guardan como consumos negativos) y costo
 * promedio ponderado de las salidas de esta OT (al que se valoriza la devolución).
 */
export function netConsumedByMaterial(
  consumptions: { materialId: string; quantity: number; unitCost: number }[],
): Map<string, { netQty: number; avgUnitCost: number }> {
  const acc = new Map<
    string,
    { net: number; outQty: number; outCost: number }
  >();
  for (const c of consumptions) {
    const cur = acc.get(c.materialId) ?? { net: 0, outQty: 0, outCost: 0 };
    cur.net += c.quantity;
    if (c.quantity > 0) {
      cur.outQty += c.quantity;
      cur.outCost += c.quantity * c.unitCost;
    }
    acc.set(c.materialId, cur);
  }
  const out = new Map<string, { netQty: number; avgUnitCost: number }>();
  for (const [materialId, a] of acc)
    out.set(materialId, {
      netQty: round4(a.net),
      avgUnitCost: a.outQty > 0 ? round4(a.outCost / a.outQty) : 0,
    });
  return out;
}

export function hasNetConsumptions(
  consumptions: { materialId: string; quantity: number; unitCost: number }[],
): boolean {
  return [...netConsumedByMaterial(consumptions).values()].some(
    (v) => v.netQty > 0,
  );
}

/** Atrasada: fecha compromiso (o fin planificado si no hay) anterior a hoy en Lima y la OT sigue abierta. */
export function isWorkOrderOverdue(
  status: string,
  dueAt: string | null,
  scheduledEnd: string | null,
  now: Date = new Date(),
): boolean {
  if ((WORK_ORDER_FINAL_STATUSES as readonly string[]).includes(status))
    return false;
  const d = isoDatePart(dueAt ?? scheduledEnd);
  return d !== null && d < limaTodayIso(now);
}

/** Ingreso de stock terminado al cerrar una OT de stock (promedio ponderado con el costo real unitario). */
export function finishedStockAfterClose(
  currentQty: number,
  currentAvgCost: number,
  producedQty: number,
  actualTotal: number,
): { qty: number; avgCost: number; unitActualCost: number } {
  const unitActualCost = producedQty > 0 ? actualTotal / producedQty : 0;
  const qty = round4(currentQty + producedQty);
  const avgCost =
    currentQty <= 0
      ? round4(unitActualCost)
      : round4(
          (currentQty * currentAvgCost + producedQty * unitActualCost) /
            (currentQty + producedQty),
        );
  return { qty, avgCost, unitActualCost: round4(unitActualCost) };
}

/**
 * Límites de la lista de materiales frente a lo consumido (se revalidan dentro de la transacción).
 * Devuelve el tipo de error y el mensaje, o null si el cambio es válido.
 */
export function materialLineLimitError(
  lines: {
    id: string;
    materialId: string | null;
    plannedQty: number;
    sortOrder: number;
    unit: string;
  }[],
  consumptions: { materialId: string; quantity: number }[],
  lineId: string,
  change:
    | { kind: 'delete' }
    | { kind: 'update'; plannedQty?: number; materialId?: string | null },
): { status: 400 | 409; message: string } | null {
  const line = lines.find((l) => l.id === lineId);
  if (!line) return null;
  const consumed =
    allocateConsumedToLines(lines, consumptions).get(lineId) ?? 0;
  if (change.kind === 'delete')
    return consumed > 0
      ? {
          status: 409,
          message:
            'La línea tiene consumos: devuelve el material antes de quitarla',
        }
      : null;
  if (
    change.materialId !== undefined &&
    change.materialId !== line.materialId &&
    consumed > 0
  )
    return {
      status: 400,
      message: 'No se puede cambiar el material de una línea con consumos',
    };
  if (change.plannedQty !== undefined && change.plannedQty < consumed)
    return {
      status: 400,
      message: `No se puede planificar menos de lo ya consumido (${consumed} ${line.unit})`,
    };
  return null;
}
