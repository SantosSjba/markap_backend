/**
 * Costeo de existencias (puro): kárdex, PEPS y promedio ponderado, asiento PCGE
 * por motivo y líneas del formato 13.1. El kárdex y el valorizado salen de la
 * misma reproducción de movimientos, así que siempre coinciden.
 */
import {
  CONTABILIDAD_INVENTORY_COST_METHOD,
  CONTABILIDAD_INVENTORY_COUNTERPART_ACCOUNTS,
  CONTABILIDAD_INVENTORY_INBOUND_REASONS,
  CONTABILIDAD_INVENTORY_OFFSET_TYPE,
  CONTABILIDAD_INVENTORY_OPERATION_TYPE_BY_REASON,
  CONTABILIDAD_INVENTORY_OUTBOUND_REASONS,
  CONTABILIDAD_INVENTORY_REASON,
  type ContabilidadInventoryReason,
  inventoryUnitCode,
} from '../constants/contabilidad-inventory.defaults';

const QTY_EPS = 0.00005;

export const roundQty = (v: number) => Math.round(v * 10000) / 10000;
export const roundUnitCost = (v: number) => Math.round(v * 10000) / 10000;
export const roundMoney = (v: number) => Math.round(v * 100) / 100;

export type InventoryDirection = 'IN' | 'OUT';

/** Movimiento vigente, en el orden del kárdex (fecha y registro). */
export interface InventoryFact {
  id: string;
  date: string;
  direction: InventoryDirection;
  /** Cantidad positiva. */
  quantity: number;
  /** Solo entradas: costo unitario (4 decimales). */
  unitCost?: number | null;
}

export interface InventoryLayer {
  movementId: string;
  remainingQty: number;
  unitCost: number;
}

export interface InventoryReplayLine {
  id: string;
  date: string;
  direction: InventoryDirection;
  quantity: number;
  unitCost: number;
  totalAmount: number;
  runningQuantity: number;
  runningValue: number;
  runningUnitCost: number;
}

export interface InventoryReplayResult {
  lines: InventoryReplayLine[];
  quantity: number;
  value: number;
  unitCost: number;
  /** PEPS: capas con saldo; promedio: una capa sintética. */
  layers: InventoryLayer[];
}

export class InsufficientStockError extends Error {
  constructor(
    readonly movementId: string,
    readonly available: number,
    readonly requested: number,
  ) {
    super(
      `Stock insuficiente: disponible ${available.toFixed(4)}, solicitado ${requested.toFixed(4)}.`,
    );
  }
}

const layersValue = (layers: InventoryLayer[]) =>
  roundMoney(layers.reduce((s, l) => s + l.remainingQty * l.unitCost, 0));

/**
 * Reproduce los movimientos (ya ordenados) con el método indicado.
 * - PEPS: valor = Σ cantidad restante × costo de cada capa; la salida consume
 *   las capas más antiguas.
 * - Promedio: la salida se valoriza al costo promedio vigente; una salida que
 *   agota el stock se lleva el valor exacto restante.
 */
export function replayInventory(
  method: string,
  facts: readonly InventoryFact[],
): InventoryReplayResult {
  const peps = method === CONTABILIDAD_INVENTORY_COST_METHOD.PEPS;
  let qty = 0;
  let value = 0;
  let layers: InventoryLayer[] = [];
  const lines: InventoryReplayLine[] = [];

  for (const f of facts) {
    const q = roundQty(Math.abs(f.quantity));
    let unitCost: number;
    let total: number;
    if (f.direction === 'IN') {
      unitCost = roundUnitCost(f.unitCost ?? 0);
      total = roundMoney(q * unitCost);
      qty = roundQty(qty + q);
      if (peps) {
        layers.push({ movementId: f.id, remainingQty: q, unitCost });
        value = layersValue(layers);
      } else {
        value = roundMoney(value + total);
      }
    } else {
      if (q > qty + QTY_EPS) throw new InsufficientStockError(f.id, qty, q);
      if (peps) {
        let pending = q;
        const next: InventoryLayer[] = [];
        for (const layer of layers) {
          if (pending <= QTY_EPS) {
            next.push(layer);
            continue;
          }
          const take = Math.min(pending, layer.remainingQty);
          pending = roundQty(pending - take);
          const remaining = roundQty(layer.remainingQty - take);
          if (remaining > QTY_EPS)
            next.push({ ...layer, remainingQty: remaining });
        }
        layers = next;
        qty = roundQty(qty - q);
        const newValue = layersValue(layers);
        total = roundMoney(value - newValue);
        value = newValue;
      } else {
        const exhausts = Math.abs(qty - q) <= QTY_EPS;
        total = exhausts ? value : roundMoney((value / qty) * q);
        qty = exhausts ? 0 : roundQty(qty - q);
        value = exhausts ? 0 : roundMoney(value - total);
      }
      unitCost = q > 0 ? roundUnitCost(total / q) : 0;
    }
    lines.push({
      id: f.id,
      date: f.date,
      direction: f.direction,
      quantity: q,
      unitCost,
      totalAmount: total,
      runningQuantity: qty,
      runningValue: value,
      runningUnitCost: qty > QTY_EPS ? roundUnitCost(value / qty) : 0,
    });
  }

  if (!peps) {
    layers =
      qty > QTY_EPS
        ? [
            {
              movementId: '',
              remainingQty: qty,
              unitCost: roundUnitCost(value / qty),
            },
          ]
        : [];
  }
  return {
    lines,
    quantity: qty,
    value,
    unitCost: qty > QTY_EPS ? roundUnitCost(value / qty) : 0,
    layers,
  };
}

// ---------------------------------------------------------------------------
// Motivos y asiento PCGE
// ---------------------------------------------------------------------------

export function inventoryDirection(
  movementType: string,
  signedQuantity: number,
): InventoryDirection {
  if (movementType === 'IN') return 'IN';
  if (movementType === 'OUT') return 'OUT';
  return signedQuantity >= 0 ? 'IN' : 'OUT';
}

/** Motivo efectivo (los movimientos antiguos no lo tienen). */
export function inventoryReason(
  reason: string | null | undefined,
  movementType: string,
  direction: InventoryDirection,
): ContabilidadInventoryReason {
  if (reason) return reason as ContabilidadInventoryReason;
  if (movementType === 'ADJUST') return CONTABILIDAD_INVENTORY_REASON.AJUSTE;
  return direction === 'IN'
    ? CONTABILIDAD_INVENTORY_REASON.COMPRA
    : CONTABILIDAD_INVENTORY_REASON.VENTA;
}

export function validateInventoryReason(
  reason: string,
  direction: InventoryDirection,
): string | null {
  const allowed =
    direction === 'IN'
      ? CONTABILIDAD_INVENTORY_INBOUND_REASONS
      : CONTABILIDAD_INVENTORY_OUTBOUND_REASONS;
  return allowed.includes(reason as ContabilidadInventoryReason)
    ? null
    : `El motivo «${reason}» no corresponde a ${direction === 'IN' ? 'una entrada' : 'una salida'}.`;
}

export interface InventoryPostingPlan {
  /** Lado de la cuenta de inventario (20–28). */
  inventorySide: 'DEBIT' | 'CREDIT';
  /** Cuentas candidatas para la contrapartida (la primera que exista). */
  counterpartCandidates: string[];
}

/**
 * Asiento PCGE de un movimiento de almacén (null = sin asiento):
 * - Compra: Dr 20 / Cr 61 (la compra ya está en la 60) o Cr 421.
 * - Devolución de cliente: Dr 20 / Cr 69. Producción: Dr 21 / Cr 71.
 * - Ajuste (sobrante): Dr 20 / Cr 759. Saldo inicial: sin asiento (va en la apertura).
 * - Venta: Dr 69 / Cr 20. Consumo: Dr 61 / Cr 20. Merma y faltante: Dr 659 / Cr 20.
 * - Devolución a proveedor: Dr 61 (o 421) / Cr 20.
 */
export function inventoryPostingPlan(input: {
  stockAccountCode: string;
  direction: InventoryDirection;
  reason: ContabilidadInventoryReason;
  offsetType?: string | null;
}): InventoryPostingPlan | null {
  const A = CONTABILIDAD_INVENTORY_COUNTERPART_ACCOUNTS;
  const code = input.stockAccountCode;
  const payable =
    input.offsetType === CONTABILIDAD_INVENTORY_OFFSET_TYPE.PAYABLE;
  if (input.direction === 'IN') {
    const debit = (candidates: string[]): InventoryPostingPlan => ({
      inventorySide: 'DEBIT',
      counterpartCandidates: candidates,
    });
    switch (input.reason) {
      case 'SALDO_INICIAL':
        return null;
      case 'DEVOLUCION_CLIENTE':
        return debit(A.costOfSales(code));
      case 'PRODUCCION':
        return debit(A.productionVariation());
      case 'AJUSTE':
        return debit(A.surplus());
      default:
        return debit(payable ? A.payable() : A.variation(code));
    }
  }
  const credit = (candidates: string[]): InventoryPostingPlan => ({
    inventorySide: 'CREDIT',
    counterpartCandidates: candidates,
  });
  switch (input.reason) {
    case 'CONSUMO':
      return credit(A.variation(code));
    case 'MERMA':
    case 'AJUSTE':
      return credit(A.shrinkage());
    case 'DEVOLUCION_PROVEEDOR':
      return credit(payable ? A.payable() : A.variation(code));
    default:
      return credit(A.costOfSales(code));
  }
}

// ---------------------------------------------------------------------------
// Formato 13.1 — Registro de inventario permanente valorizado
// ---------------------------------------------------------------------------

export interface Format131MovementInput extends InventoryFact {
  reason: ContabilidadInventoryReason;
  operationType?: string | null;
  documentType?: string | null;
  documentSeries?: string | null;
  documentNumber?: string | null;
}

export interface Format131ItemInput {
  id: string;
  code: string;
  description: string;
  unit: string;
  stockType: string;
  costMethod: string;
  /** Movimientos vigentes hasta el cierre del periodo, en orden. */
  movements: Format131MovementInput[];
}

export interface Format131Line {
  itemId: string;
  movementId: string | null;
  period: string;
  correlative: string;
  establishmentCode: string;
  catalogCode: string;
  stockType: string;
  itemCode: string;
  itemDescription: string;
  unitCode: string;
  valuationMethod: string;
  documentDate: string;
  documentType: string;
  documentSeries: string;
  documentNumber: string;
  operationType: string;
  qtyIn: number;
  unitCostIn: number;
  totalCostIn: number;
  qtyOut: number;
  unitCostOut: number;
  totalCostOut: number;
  qtyBalance: number;
  unitCostBalance: number;
  totalCostBalance: number;
  isOpening: boolean;
}

/**
 * Líneas del 13.1 de un periodo: por existencia, el saldo inicial (tipo de
 * operación 16) y luego cada movimiento del mes con su saldo valorizado.
 */
export function buildFormat131Lines(input: {
  year: number;
  month: number;
  items: readonly Format131ItemInput[];
}): Format131Line[] {
  const period = `${input.year}${String(input.month).padStart(2, '0')}00`;
  const from = `${input.year}-${String(input.month).padStart(2, '0')}-01`;
  const lines: Format131Line[] = [];
  let seq = 0;

  for (const item of input.items) {
    const replay = replayInventory(item.costMethod, item.movements);
    const byId = new Map(item.movements.map((m) => [m.id, m]));
    const base = {
      itemId: item.id,
      period,
      establishmentCode: '0000',
      catalogCode: '9',
      stockType: item.stockType,
      itemCode: item.code,
      itemDescription: item.description,
      unitCode: inventoryUnitCode(item.unit),
      valuationMethod:
        item.costMethod === CONTABILIDAD_INVENTORY_COST_METHOD.PEPS ? '2' : '1',
    };
    const before = replay.lines.filter((l) => l.date < from);
    const within = replay.lines.filter((l) => l.date >= from);
    if (!within.length && !before.length) continue;
    const opening = before[before.length - 1];
    const openingQty = opening?.runningQuantity ?? 0;
    const openingValue = opening?.runningValue ?? 0;
    if (Math.abs(openingQty) > QTY_EPS || Math.abs(openingValue) >= 0.005) {
      seq += 1;
      lines.push({
        ...base,
        movementId: null,
        correlative: `M${seq}`,
        documentDate: from,
        documentType: '00',
        documentSeries: '0',
        documentNumber: '0',
        operationType:
          CONTABILIDAD_INVENTORY_OPERATION_TYPE_BY_REASON.SALDO_INICIAL,
        qtyIn: openingQty,
        unitCostIn: opening?.runningUnitCost ?? 0,
        totalCostIn: openingValue,
        qtyOut: 0,
        unitCostOut: 0,
        totalCostOut: 0,
        qtyBalance: openingQty,
        unitCostBalance: opening?.runningUnitCost ?? 0,
        totalCostBalance: openingValue,
        isOpening: true,
      });
    }
    for (const l of within) {
      const m = byId.get(l.id)!;
      seq += 1;
      const isIn = l.direction === 'IN';
      lines.push({
        ...base,
        movementId: l.id,
        correlative: `M${seq}`,
        documentDate: l.date,
        documentType: m.documentType?.trim() || '00',
        documentSeries: m.documentSeries?.trim() || '0',
        documentNumber:
          m.documentNumber?.trim() ||
          m.id.replace(/-/g, '').slice(0, 8).toUpperCase(),
        operationType:
          m.operationType?.trim() ||
          CONTABILIDAD_INVENTORY_OPERATION_TYPE_BY_REASON[m.reason] ||
          '99',
        qtyIn: isIn ? l.quantity : 0,
        unitCostIn: isIn ? l.unitCost : 0,
        totalCostIn: isIn ? l.totalAmount : 0,
        qtyOut: isIn ? 0 : l.quantity,
        unitCostOut: isIn ? 0 : l.unitCost,
        totalCostOut: isIn ? 0 : l.totalAmount,
        qtyBalance: l.runningQuantity,
        unitCostBalance: l.runningUnitCost,
        totalCostBalance: l.runningValue,
        isOpening: false,
      });
    }
  }
  return lines;
}

/** Movimiento de almacén tal como se guarda (fecha ya en `AAAA-MM-DD`). */
export interface InventoryMovementRecord {
  id: string;
  movementDate: string;
  movementType: string;
  /** Cantidad con signo (los ajustes pueden ser negativos). */
  quantity: number;
  unitCost: number;
  reason?: string | null;
  operationType?: string | null;
  documentType?: string | null;
  documentSeries?: string | null;
  documentNumber?: string | null;
}

/**
 * Movimiento guardado → entrada del 13.1 (dirección, motivo efectivo y datos
 * del documento / tipo de operación tabla 12). Lo usan el kárdex y el PLE.
 */
export function toFormat131Movement(
  r: InventoryMovementRecord,
): Format131MovementInput {
  const direction = inventoryDirection(r.movementType, r.quantity);
  return {
    id: r.id,
    date: r.movementDate,
    direction,
    quantity: Math.abs(r.quantity),
    unitCost: direction === 'IN' ? r.unitCost : null,
    reason: inventoryReason(r.reason, r.movementType, direction),
    operationType: r.operationType ?? null,
    documentType: r.documentType ?? null,
    documentSeries: r.documentSeries ?? null,
    documentNumber: r.documentNumber ?? null,
  };
}
