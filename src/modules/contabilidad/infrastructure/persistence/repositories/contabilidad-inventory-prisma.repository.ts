import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  formatDateOnly,
  parseDateOnly,
} from '../../../../../shared/domain/utils/peru-date.util';
import {
  Atomic,
  PrismaService,
} from '../../../../../shared/infrastructure/database/prisma/prisma.service';
import {
  CONTABILIDAD_INVENTORY_COST_METHOD,
  CONTABILIDAD_INVENTORY_COST_METHOD_LABELS,
  CONTABILIDAD_INVENTORY_MOVEMENT_STATUS,
  CONTABILIDAD_INVENTORY_MOVEMENT_STATUS_LABELS,
  CONTABILIDAD_INVENTORY_MOVEMENT_TYPE,
  CONTABILIDAD_INVENTORY_MOVEMENT_TYPE_LABELS,
  CONTABILIDAD_INVENTORY_OFFSET_TYPE,
  CONTABILIDAD_INVENTORY_OFFSET_TYPE_LABELS,
  CONTABILIDAD_INVENTORY_OPERATION_TYPE_BY_REASON,
  CONTABILIDAD_INVENTORY_OPERATION_TYPE_LABELS,
  CONTABILIDAD_INVENTORY_REASON,
  CONTABILIDAD_INVENTORY_REASON_LABELS,
  CONTABILIDAD_INVENTORY_STOCK_TYPE_LABELS,
  inventoryStockTypeForAccount,
  inventoryUnitCode,
} from '../../../domain/constants/contabilidad-inventory.defaults';
import { CONTABILIDAD_JOURNAL_SOURCE_TYPE } from '../../../domain/constants/contabilidad-journal.defaults';
import {
  contabilidadPeriodLabel,
  contabilidadPeriodLastDay,
  CONTABILIDAD_PERIOD_STATUS,
} from '../../../domain/constants/contabilidad-period.defaults';
import type {
  AnnulInventoryMovementInput,
  ContabilidadInventoryItemDto,
  ContabilidadInventoryKardexDto,
  ContabilidadInventoryKardexLineDto,
  ContabilidadInventoryMovementDto,
  ContabilidadInventoryRepository,
  ContabilidadInventoryValuedLineDto,
  CreateInventoryItemInput,
  CreateInventoryMovementInput,
  InventoryFormat131Dto,
  InventoryValuedBalanceDto,
  ListInventoryItemsFilters,
  ListInventoryMovementsFilters,
  UpdateInventoryItemInput,
} from '../../../domain/repositories/contabilidad-inventory.repository';
import type { ContabilidadJournalRepository } from '../../../domain/repositories/contabilidad-journal.repository';
import { CONTABILIDAD_JOURNAL_REPOSITORY } from '../../../domain/repositories/contabilidad-journal.repository';
import {
  buildFormat131Lines,
  type Format131MovementInput,
  InsufficientStockError,
  type InventoryFact,
  type InventoryReplayLine,
  type InventoryReplayResult,
  inventoryDirection,
  inventoryPostingPlan,
  inventoryReason,
  replayInventory,
  roundMoney,
  roundQty,
  roundUnitCost,
  validateInventoryReason,
} from '../../../domain/utils/contabilidad-inventory-costing.util';
import {
  CONTABILIDAD_INVENTORY_STOCK_STATUS_LABELS,
  inventoryStockStatus,
  isBelowMinStock,
  normalizeMinStock,
} from '../../../domain/utils/contabilidad-inventory-stock.util';
import { ContabilidadPrismaLedgerReader } from './contabilidad-ledger-prisma.reader';

const itemInclude = {
  account: { select: { id: true, code: true, name: true } },
  _count: { select: { movements: true } },
} as const;

type ItemRow = Prisma.ContabilidadInventoryItemGetPayload<{
  include: typeof itemInclude;
}>;

const movementInclude = {
  item: { select: { id: true, code: true, description: true } },
} as const;

type MovementRow = Prisma.ContabilidadInventoryMovementGetPayload<{
  include: typeof movementInclude;
}>;

type MovementBase = Prisma.ContabilidadInventoryMovementGetPayload<object>;

const fq = (v: number) => roundQty(v).toFixed(4);
const fc = (v: number) => roundUnitCost(v).toFixed(4);
const fm = (v: number) => roundMoney(v).toFixed(2);

function mapItem(row: ItemRow): ContabilidadInventoryItemDto {
  const qty = Number(row.quantityOnHand);
  const value = Number(row.stockValue);
  const minStock = row.minStock != null ? Number(row.minStock) : null;
  const stockStatus = inventoryStockStatus(qty, minStock);
  return {
    id: row.id,
    legalEntityId: row.legalEntityId,
    code: row.code,
    description: row.description,
    accountId: row.accountId,
    accountCode: row.account.code,
    accountName: row.account.name,
    unit: row.unit,
    unitCode: inventoryUnitCode(row.unit),
    stockType: row.stockType,
    stockTypeLabel:
      CONTABILIDAD_INVENTORY_STOCK_TYPE_LABELS[row.stockType] ?? row.stockType,
    costMethod: row.costMethod,
    costMethodLabel:
      CONTABILIDAD_INVENTORY_COST_METHOD_LABELS[row.costMethod] ??
      row.costMethod,
    quantityOnHand: fq(qty),
    avgUnitCost: fc(qty > 0 ? value / qty : 0),
    valuedBalance: fm(value),
    minStock: minStock != null ? fq(minStock) : null,
    stockStatus,
    stockStatusLabel: CONTABILIDAD_INVENTORY_STOCK_STATUS_LABELS[stockStatus],
    belowMinStock: isBelowMinStock(qty, minStock),
    isActive: row.isActive,
    hasMovements: row._count.movements > 0,
  };
}

function toFact(row: MovementBase): InventoryFact {
  const qty = Number(row.quantity);
  const direction = inventoryDirection(row.movementType, qty);
  return {
    id: row.id,
    date: formatDateOnly(row.movementDate),
    direction,
    quantity: Math.abs(qty),
    unitCost: direction === 'IN' ? Number(row.unitCost) : null,
  };
}

function movementMeta(row: MovementBase) {
  const qty = Number(row.quantity);
  const direction = inventoryDirection(row.movementType, qty);
  const reason = inventoryReason(row.reason, row.movementType, direction);
  const operationType =
    row.operationType ??
    CONTABILIDAD_INVENTORY_OPERATION_TYPE_BY_REASON[reason] ??
    '99';
  return { direction, reason, operationType };
}

function mapMovement(
  row: MovementRow,
  running: InventoryReplayLine | null,
): ContabilidadInventoryMovementDto {
  const { direction, reason, operationType } = movementMeta(row);
  return {
    id: row.id,
    itemId: row.itemId,
    itemCode: row.item.code,
    itemDescription: row.item.description,
    periodId: row.periodId,
    movementType: row.movementType,
    movementTypeLabel:
      CONTABILIDAD_INVENTORY_MOVEMENT_TYPE_LABELS[row.movementType] ??
      row.movementType,
    direction,
    reason,
    reasonLabel: CONTABILIDAD_INVENTORY_REASON_LABELS[reason] ?? reason,
    operationType,
    operationTypeLabel:
      CONTABILIDAD_INVENTORY_OPERATION_TYPE_LABELS[operationType] ??
      operationType,
    movementDate: formatDateOnly(row.movementDate),
    quantity: fq(Number(row.quantity)),
    unitCost: fc(Number(row.unitCost)),
    totalAmount: fm(Number(row.totalAmount)),
    offsetType: row.offsetType,
    offsetTypeLabel: row.offsetType
      ? (CONTABILIDAD_INVENTORY_OFFSET_TYPE_LABELS[row.offsetType] ??
        row.offsetType)
      : null,
    documentType: row.documentType,
    documentSeries: row.documentSeries,
    documentNumber: row.documentNumber,
    notes: row.notes,
    journalEntryId: row.journalEntryId,
    status: row.status,
    statusLabel:
      CONTABILIDAD_INVENTORY_MOVEMENT_STATUS_LABELS[row.status] ?? row.status,
    annulledAt: row.annulledAt?.toISOString() ?? null,
    annulReason: row.annulReason,
    reversalJournalEntryId: row.reversalJournalEntryId,
    runningQuantity: running ? fq(running.runningQuantity) : null,
    runningValue: running ? fm(running.runningValue) : null,
    runningUnitCost: running ? fc(running.runningUnitCost) : null,
    createdAt: row.createdAt.toISOString(),
  };
}

const ACTIVE = CONTABILIDAD_INVENTORY_MOVEMENT_STATUS.ACTIVE;
const kardexOrder: Prisma.ContabilidadInventoryMovementOrderByWithRelationInput[] =
  [{ movementDate: 'asc' }, { createdAt: 'asc' }];

@Injectable()
export class ContabilidadInventoryPrismaRepository implements ContabilidadInventoryRepository {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(CONTABILIDAD_JOURNAL_REPOSITORY)
    private readonly journal: ContabilidadJournalRepository,
  ) {}

  // -- Ítems ------------------------------------------------------------------

  async listItems(applicationId: string, filters: ListInventoryItemsFilters) {
    const search = filters.search?.trim();
    const rows = await this.prisma.contabilidadInventoryItem.findMany({
      where: {
        applicationId,
        ...(filters.legalEntityId
          ? { legalEntityId: filters.legalEntityId }
          : {}),
        ...(filters.activeOnly !== false ? { isActive: true } : {}),
        ...(filters.accountId ? { accountId: filters.accountId } : {}),
        ...(search
          ? {
              OR: [
                { code: { contains: search, mode: 'insensitive' } },
                { description: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      include: itemInclude,
      orderBy: [{ code: 'asc' }],
    });
    const all = rows.map(mapItem);
    const summary = {
      total: all.length,
      // Alertas solo de ítems activos (los inactivos no se reponen).
      outOfStock: all.filter((i) => i.isActive && i.stockStatus === 'OUT')
        .length,
      belowMinStock: all.filter((i) => i.isActive && i.belowMinStock).length,
      valuedTotal: fm(all.reduce((s, i) => s + Number(i.valuedBalance), 0)),
    };
    const items = !filters.stockStatus
      ? all
      : filters.stockStatus === 'LOW'
        ? all.filter((i) => i.belowMinStock)
        : all.filter((i) => i.stockStatus === filters.stockStatus);
    return { items, summary };
  }

  async getItem(applicationId: string, id: string) {
    const row = await this.prisma.contabilidadInventoryItem.findFirst({
      where: { applicationId, id },
      include: itemInclude,
    });
    return row ? mapItem(row) : null;
  }

  private async requireStockAccount(applicationId: string, accountId: string) {
    const account = await this.prisma.contabilidadAccount.findFirst({
      where: { applicationId, id: accountId, isMovement: true, isActive: true },
      select: { id: true, code: true },
    });
    if (!account) throw new Error('Cuenta de inventario inválida.');
    if (!/^2[0-8]/.test(account.code)) {
      throw new Error(
        'La cuenta debe ser de existencias (elemento 2, cuentas 20 a 28).',
      );
    }
    return account;
  }

  private assertCostMethod(method: string) {
    if (
      !Object.values(CONTABILIDAD_INVENTORY_COST_METHOD).includes(
        method as never,
      )
    ) {
      throw new Error('Método de costeo inválido (PROMEDIO o PEPS).');
    }
  }

  private assertStockType(stockType: string) {
    if (!CONTABILIDAD_INVENTORY_STOCK_TYPE_LABELS[stockType]) {
      throw new Error('Tipo de existencia inválido (tabla 5 SUNAT).');
    }
  }

  async createItem(
    applicationId: string,
    input: CreateInventoryItemInput & { legalEntityId: string },
  ) {
    const account = await this.requireStockAccount(
      applicationId,
      input.accountId,
    );
    const costMethod =
      input.costMethod?.trim().toUpperCase() ||
      CONTABILIDAD_INVENTORY_COST_METHOD.PROMEDIO;
    this.assertCostMethod(costMethod);
    const stockType =
      input.stockType?.trim() || inventoryStockTypeForAccount(account.code);
    this.assertStockType(stockType);
    const code = input.code.trim().toUpperCase();
    const duplicate = await this.prisma.contabilidadInventoryItem.findFirst({
      where: { legalEntityId: input.legalEntityId, code },
      select: { id: true },
    });
    if (duplicate) {
      throw new Error(
        `Ya existe un ítem con el código ${code} en esta empresa.`,
      );
    }

    const row = await this.prisma.contabilidadInventoryItem.create({
      data: {
        applicationId,
        legalEntityId: input.legalEntityId,
        code,
        description: input.description.trim(),
        accountId: account.id,
        unit: input.unit?.trim().toUpperCase() || 'UN',
        stockType,
        costMethod,
        minStock: normalizeMinStock(input.minStock) ?? null,
      },
      include: itemInclude,
    });
    return mapItem(row);
  }

  async updateItem(
    applicationId: string,
    id: string,
    input: UpdateInventoryItemInput,
  ) {
    const existing = await this.prisma.contabilidadInventoryItem.findFirst({
      where: { applicationId, id },
      include: itemInclude,
    });
    if (!existing) throw new Error('Ítem no encontrado.');
    const hasMovements = existing._count.movements > 0;
    const costMethod = input.costMethod?.trim().toUpperCase();
    if (costMethod && costMethod !== existing.costMethod) {
      this.assertCostMethod(costMethod);
      if (hasMovements) {
        throw new Error(
          'No se puede cambiar el método de costeo: el ítem ya tiene movimientos. Cree un ítem nuevo si necesita otro método.',
        );
      }
    }
    if (input.accountId && input.accountId !== existing.accountId) {
      if (hasMovements) {
        throw new Error(
          'No se puede cambiar la cuenta contable: el ítem ya tiene movimientos.',
        );
      }
      await this.requireStockAccount(applicationId, input.accountId);
    }
    if (input.stockType) this.assertStockType(input.stockType.trim());
    const minStock = normalizeMinStock(input.minStock);

    const row = await this.prisma.contabilidadInventoryItem.update({
      where: { id },
      data: {
        ...(input.description !== undefined
          ? { description: input.description.trim() }
          : {}),
        ...(input.accountId ? { accountId: input.accountId } : {}),
        ...(input.unit !== undefined
          ? { unit: input.unit.trim().toUpperCase() || 'UN' }
          : {}),
        ...(input.stockType ? { stockType: input.stockType.trim() } : {}),
        ...(costMethod ? { costMethod } : {}),
        ...(minStock !== undefined ? { minStock } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
      include: itemInclude,
    });
    return mapItem(row);
  }

  // -- Kárdex -----------------------------------------------------------------

  /** Movimientos vigentes de los ítems (una sola consulta), en orden de kárdex. */
  private async activeMovementsByItem(
    itemIds: readonly string[],
    upTo?: string | null,
  ): Promise<Map<string, MovementBase[]>> {
    const map = new Map<string, MovementBase[]>();
    if (!itemIds.length) return map;
    const rows = await this.prisma.contabilidadInventoryMovement.findMany({
      where: {
        itemId: { in: [...itemIds] },
        status: ACTIVE,
        ...(upTo ? { movementDate: { lte: parseDateOnly(upTo) } } : {}),
      },
      orderBy: kardexOrder,
    });
    for (const r of rows) {
      const list = map.get(r.itemId) ?? [];
      list.push(r);
      map.set(r.itemId, list);
    }
    return map;
  }

  private replay(method: string, rows: MovementBase[]): InventoryReplayResult {
    try {
      return replayInventory(method, rows.map(toFact));
    } catch (e) {
      if (e instanceof InsufficientStockError) {
        throw new Error(
          `El kárdex queda con stock negativo: ${e.message} Revise el orden de los movimientos.`,
        );
      }
      throw e;
    }
  }

  /** Actualiza las cachés del ítem y las capas PEPS a partir del kárdex. */
  private async syncItemCache(
    itemId: string,
    method: string,
    rows: MovementBase[],
    result: InventoryReplayResult,
  ) {
    await this.prisma.contabilidadInventoryItem.update({
      where: { id: itemId },
      data: {
        quantityOnHand: result.quantity,
        avgUnitCost: result.unitCost,
        stockValue: result.value,
      },
    });
    if (method !== CONTABILIDAD_INVENTORY_COST_METHOD.PEPS) return;
    const remaining = new Map(
      result.layers.map((l) => [l.movementId, l.remainingQty]),
    );
    for (const row of rows) {
      if (toFact(row).direction !== 'IN') continue;
      const next = remaining.get(row.id) ?? 0;
      if (Number(row.remainingQty ?? 0) !== next) {
        await this.prisma.contabilidadInventoryMovement.update({
          where: { id: row.id },
          data: { remainingQty: next },
        });
      }
    }
  }

  async listMovements(
    applicationId: string,
    filters: ListInventoryMovementsFilters,
  ) {
    const rows = await this.prisma.contabilidadInventoryMovement.findMany({
      where: {
        applicationId,
        ...(filters.legalEntityId
          ? { item: { legalEntityId: filters.legalEntityId } }
          : {}),
        ...(filters.periodId ? { periodId: filters.periodId } : {}),
        ...(filters.itemId ? { itemId: filters.itemId } : {}),
        ...(filters.movementType
          ? { movementType: filters.movementType.toUpperCase() }
          : {}),
        ...(filters.reason ? { reason: filters.reason.toUpperCase() } : {}),
        ...(filters.status ? { status: filters.status.toUpperCase() } : {}),
        ...(filters.dateFrom || filters.dateTo
          ? {
              movementDate: {
                ...(filters.dateFrom
                  ? { gte: parseDateOnly(filters.dateFrom) }
                  : {}),
                ...(filters.dateTo
                  ? { lte: parseDateOnly(filters.dateTo) }
                  : {}),
              },
            }
          : {}),
      },
      include: movementInclude,
      orderBy: [{ movementDate: 'desc' }, { createdAt: 'desc' }],
    });

    const itemIds = [...new Set(rows.map((r) => r.itemId))];
    const [byItem, items] = await Promise.all([
      this.activeMovementsByItem(itemIds),
      this.prisma.contabilidadInventoryItem.findMany({
        where: { id: { in: itemIds } },
        select: { id: true, costMethod: true },
      }),
    ]);
    const running = new Map<string, InventoryReplayLine>();
    for (const item of items) {
      const result = this.replay(item.costMethod, byItem.get(item.id) ?? []);
      for (const line of result.lines) running.set(line.id, line);
    }
    return {
      movements: rows.map((r) => mapMovement(r, running.get(r.id) ?? null)),
    };
  }

  private async resolveCounterpartAccountId(
    applicationId: string,
    candidates: readonly string[],
  ): Promise<string> {
    const accounts = await this.prisma.contabilidadAccount.findMany({
      where: {
        applicationId,
        code: { in: [...candidates] },
        isActive: true,
        isMovement: true,
      },
      select: { id: true, code: true },
    });
    for (const code of candidates) {
      const hit = accounts.find((a) => a.code === code);
      if (hit) return hit.id;
    }
    throw new Error(
      `Falta la cuenta de movimiento ${candidates.join(' o ')} en el plan de cuentas. Impórtela desde el catálogo PCGE.`,
    );
  }

  @Atomic()
  async createMovement(
    applicationId: string,
    input: CreateInventoryMovementInput,
    createdBy?: string | null,
  ): Promise<ContabilidadInventoryMovementDto> {
    // El kárdex del ítem se lee bajo bloqueo para no perder movimientos simultáneos.
    await // eslint-disable-next-line no-restricted-properties -- Bloqueo transaccional de lectura; no modifica filas.
    this.prisma
      .$queryRaw`SELECT id FROM contabilidad_inventory_items WHERE id = ${input.itemId} FOR UPDATE`;
    const item = await this.prisma.contabilidadInventoryItem.findFirst({
      where: { applicationId, id: input.itemId, isActive: true },
      include: itemInclude,
    });
    if (!item) throw new Error('Ítem de inventario no encontrado o inactivo.');

    const movementType = input.movementType.trim().toUpperCase();
    if (
      !Object.values(CONTABILIDAD_INVENTORY_MOVEMENT_TYPE).includes(
        movementType as never,
      )
    ) {
      throw new Error('Tipo de movimiento inválido (IN, OUT o ADJUST).');
    }
    const rawQty = Number(String(input.quantity).replace(',', '.'));
    if (!Number.isFinite(rawQty) || roundQty(rawQty) === 0) {
      throw new Error('Cantidad inválida.');
    }
    if (
      movementType !== CONTABILIDAD_INVENTORY_MOVEMENT_TYPE.ADJUST &&
      rawQty < 0
    ) {
      throw new Error('La cantidad debe ser positiva.');
    }
    const direction = inventoryDirection(movementType, rawQty);
    const absQty = roundQty(Math.abs(rawQty));
    const reason = (input.reason?.trim().toUpperCase() ||
      inventoryReason(null, movementType, direction)) as ReturnType<
      typeof inventoryReason
    >;
    const reasonError = validateInventoryReason(reason, direction);
    if (reasonError) throw new Error(reasonError);
    if (
      movementType === CONTABILIDAD_INVENTORY_MOVEMENT_TYPE.ADJUST &&
      reason !== CONTABILIDAD_INVENTORY_REASON.AJUSTE &&
      reason !== CONTABILIDAD_INVENTORY_REASON.MERMA
    ) {
      throw new Error('Los ajustes usan el motivo «Ajuste» o «Merma».');
    }

    const offsetType =
      direction === 'IN' ||
      reason === CONTABILIDAD_INVENTORY_REASON.DEVOLUCION_PROVEEDOR
        ? input.offsetType?.trim().toUpperCase() ||
          CONTABILIDAD_INVENTORY_OFFSET_TYPE.VARIATION
        : null;
    if (
      offsetType &&
      offsetType !== CONTABILIDAD_INVENTORY_OFFSET_TYPE.VARIATION &&
      offsetType !== CONTABILIDAD_INVENTORY_OFFSET_TYPE.PAYABLE
    ) {
      throw new Error('Contrapartida inválida (VARIATION o PAYABLE).');
    }

    let unitCostIn = 0;
    if (direction === 'IN') {
      unitCostIn = roundUnitCost(
        Number(String(input.unitCost ?? '').replace(',', '.')),
      );
      if (!Number.isFinite(unitCostIn) || unitCostIn <= 0) {
        throw new Error('El costo unitario es obligatorio en las entradas.');
      }
    }

    // Fecha dentro de un periodo abierto de la entidad del ítem.
    const movementDate = formatDateOnly(parseDateOnly(input.movementDate));
    const period = await this.prisma.contabilidadPeriod.findFirst({
      where: {
        applicationId,
        legalEntityId: item.legalEntityId,
        year: Number(movementDate.slice(0, 4)),
        month: Number(movementDate.slice(5, 7)),
      },
    });
    if (!period) {
      throw new Error(
        'No existe el periodo contable de la fecha del movimiento.',
      );
    }
    if (input.periodId && input.periodId !== period.id) {
      throw new Error(
        'La fecha del movimiento no corresponde al periodo seleccionado.',
      );
    }
    if (period.status !== CONTABILIDAD_PERIOD_STATUS.OPEN) {
      throw new Error(
        `${contabilidadPeriodLabel(period.year, period.month)} está cerrado: no se pueden registrar movimientos.`,
      );
    }

    // Orden cronológico: no se registran movimientos con fecha anterior al último.
    const rows =
      (await this.activeMovementsByItem([item.id])).get(item.id) ?? [];
    const last = rows[rows.length - 1];
    if (last && formatDateOnly(last.movementDate) > movementDate) {
      throw new Error(
        `El ítem tiene un movimiento posterior (${formatDateOnly(last.movementDate).split('-').reverse().join('/')}). Registre en orden cronológico o anule primero los posteriores.`,
      );
    }
    if (reason === CONTABILIDAD_INVENTORY_REASON.SALDO_INICIAL && rows.length) {
      throw new Error(
        'El saldo inicial solo puede registrarse antes de cualquier otro movimiento del ítem.',
      );
    }

    const id = randomUUID();
    const newFact: InventoryFact = {
      id,
      date: movementDate,
      direction,
      quantity: absQty,
      unitCost: direction === 'IN' ? unitCostIn : null,
    };
    let result: InventoryReplayResult;
    try {
      result = replayInventory(item.costMethod, [...rows.map(toFact), newFact]);
    } catch (e) {
      if (e instanceof InsufficientStockError) {
        throw new Error(
          `Stock insuficiente para la salida: disponible ${e.available.toFixed(4)} ${item.unit}.`,
        );
      }
      throw e;
    }
    const line = result.lines[result.lines.length - 1];

    let journalEntryId: string | null = null;
    const plan = inventoryPostingPlan({
      stockAccountCode: item.account.code,
      direction,
      reason,
      offsetType,
    });
    if (plan && line.totalAmount >= 0.005) {
      const counterpartId = await this.resolveCounterpartAccountId(
        applicationId,
        plan.counterpartCandidates,
      );
      const amount = line.totalAmount;
      const inventoryLine =
        plan.inventorySide === 'DEBIT'
          ? { accountId: item.accountId, debit: amount }
          : { accountId: item.accountId, credit: amount };
      const counterpartLine =
        plan.inventorySide === 'DEBIT'
          ? { accountId: counterpartId, credit: amount }
          : { accountId: counterpartId, debit: amount };
      const doc = [input.documentSeries, input.documentNumber]
        .filter((v) => v?.trim())
        .join('-');
      const entry = await this.journal.createAndPost(
        applicationId,
        {
          periodId: period.id,
          entryDate: movementDate,
          description: `${CONTABILIDAD_INVENTORY_REASON_LABELS[reason]} — ${item.code} ${item.description} (${fq(absQty)} ${item.unit})${doc ? ` · ${doc}` : ''}`,
          lines:
            plan.inventorySide === 'DEBIT'
              ? [inventoryLine, counterpartLine]
              : [counterpartLine, inventoryLine],
          sourceType: CONTABILIDAD_JOURNAL_SOURCE_TYPE.INVENTORY_MOVEMENT,
          sourceId: id,
        },
        createdBy,
      );
      journalEntryId = entry.id;
    }

    const created = await this.prisma.contabilidadInventoryMovement.create({
      data: {
        id,
        applicationId,
        itemId: item.id,
        periodId: period.id,
        movementType,
        reason,
        operationType: CONTABILIDAD_INVENTORY_OPERATION_TYPE_BY_REASON[reason],
        documentType: input.documentType?.trim() || null,
        documentSeries: input.documentSeries?.trim().toUpperCase() || null,
        documentNumber: input.documentNumber?.trim() || null,
        movementDate: parseDateOnly(movementDate),
        quantity:
          movementType === CONTABILIDAD_INVENTORY_MOVEMENT_TYPE.ADJUST
            ? direction === 'IN'
              ? absQty
              : -absQty
            : absQty,
        unitCost: line.unitCost,
        totalAmount: line.totalAmount,
        offsetType,
        remainingQty:
          direction === 'IN' &&
          item.costMethod === CONTABILIDAD_INVENTORY_COST_METHOD.PEPS
            ? absQty
            : null,
        notes: input.notes?.trim() || null,
        journalEntryId,
        status: ACTIVE,
        createdBy: createdBy ?? null,
      },
      include: movementInclude,
    });

    await this.syncItemCache(
      item.id,
      item.costMethod,
      [...rows, created],
      result,
    );
    return mapMovement(created, line);
  }

  @Atomic()
  async annulMovement(
    applicationId: string,
    id: string,
    input: AnnulInventoryMovementInput,
    userId?: string | null,
  ): Promise<ContabilidadInventoryMovementDto> {
    const motive = input.reason?.trim() ?? '';
    if (motive.length < 5) {
      throw new Error(
        'Indique el motivo de la anulación (mínimo 5 caracteres).',
      );
    }
    const movement = await this.prisma.contabilidadInventoryMovement.findFirst({
      where: { applicationId, id },
      include: { ...movementInclude, period: true },
    });
    if (!movement) throw new Error('Movimiento no encontrado.');
    await // eslint-disable-next-line no-restricted-properties -- Bloqueo transaccional de lectura; no modifica filas.
    this.prisma
      .$queryRaw`SELECT id FROM contabilidad_inventory_items WHERE id = ${movement.itemId} FOR UPDATE`;
    if (movement.status !== ACTIVE) {
      throw new Error('El movimiento ya está anulado.');
    }
    if (movement.period.status !== CONTABILIDAD_PERIOD_STATUS.OPEN) {
      throw new Error(
        `${contabilidadPeriodLabel(movement.period.year, movement.period.month)} está cerrado: reábralo para anular el movimiento.`,
      );
    }
    const item = await this.prisma.contabilidadInventoryItem.findFirstOrThrow({
      where: { id: movement.itemId },
      select: { id: true, costMethod: true },
    });
    const rows =
      (await this.activeMovementsByItem([item.id])).get(item.id) ?? [];
    if (rows[rows.length - 1]?.id !== movement.id) {
      throw new Error(
        'Solo se puede anular el último movimiento vigente del ítem: anule primero los movimientos posteriores.',
      );
    }

    let reversalJournalEntryId: string | null = null;
    if (movement.journalEntryId) {
      const reversal = await this.journal.reverse(
        applicationId,
        movement.journalEntryId,
        userId ?? null,
        {
          origin: 'DOCUMENT',
          reversalDate: formatDateOnly(movement.movementDate),
          reason: `Anulación de movimiento de inventario: ${motive}`,
        },
      );
      reversalJournalEntryId = reversal.id;
    }

    const updated = await this.prisma.contabilidadInventoryMovement.update({
      where: { id: movement.id },
      data: {
        status: CONTABILIDAD_INVENTORY_MOVEMENT_STATUS.ANNULLED,
        annulledAt: new Date(),
        annulledBy: userId ?? null,
        annulReason: motive,
        reversalJournalEntryId,
        remainingQty: movement.remainingQty != null ? 0 : movement.remainingQty,
        updatedBy: userId ?? null,
      },
      include: movementInclude,
    });

    const remaining = rows.slice(0, -1);
    const result = this.replay(item.costMethod, remaining);
    await this.syncItemCache(item.id, item.costMethod, remaining, result);
    return mapMovement(updated, null);
  }

  async getKardex(
    applicationId: string,
    itemId: string,
    window?: { dateFrom?: string | null; dateTo?: string | null },
  ): Promise<ContabilidadInventoryKardexDto> {
    const row = await this.prisma.contabilidadInventoryItem.findFirst({
      where: { applicationId, id: itemId },
      include: itemInclude,
    });
    if (!row) throw new Error('Ítem no encontrado.');
    const dateFrom = window?.dateFrom?.trim() || null;
    const dateTo = window?.dateTo?.trim() || null;
    const rows =
      (await this.activeMovementsByItem([itemId], dateTo)).get(itemId) ?? [];
    const result = this.replay(row.costMethod, rows);
    const byId = new Map(rows.map((r) => [r.id, r]));

    const before = dateFrom
      ? result.lines.filter((l) => l.date < dateFrom)
      : [];
    const within = dateFrom
      ? result.lines.filter((l) => l.date >= dateFrom)
      : result.lines;
    const opening = before[before.length - 1];
    const balance = (l?: InventoryReplayLine) => ({
      quantity: fq(l?.runningQuantity ?? 0),
      unitCost: fc(l?.runningUnitCost ?? 0),
      value: fm(l?.runningValue ?? 0),
    });

    const lines: ContabilidadInventoryKardexLineDto[] = within.map((l) => {
      const m = byId.get(l.id)!;
      const meta = movementMeta(m);
      const isIn = l.direction === 'IN';
      return {
        id: l.id,
        movementDate: l.date,
        movementType: m.movementType,
        direction: l.direction,
        reason: meta.reason,
        reasonLabel:
          CONTABILIDAD_INVENTORY_REASON_LABELS[meta.reason] ?? meta.reason,
        operationType: meta.operationType,
        documentType: m.documentType,
        documentSeries: m.documentSeries,
        documentNumber: m.documentNumber,
        qtyIn: fq(isIn ? l.quantity : 0),
        unitCostIn: fc(isIn ? l.unitCost : 0),
        totalIn: fm(isIn ? l.totalAmount : 0),
        qtyOut: fq(isIn ? 0 : l.quantity),
        unitCostOut: fc(isIn ? 0 : l.unitCost),
        totalOut: fm(isIn ? 0 : l.totalAmount),
        quantity: fq(isIn ? l.quantity : -l.quantity),
        unitCost: fc(l.unitCost),
        totalAmount: fm(l.totalAmount),
        runningQuantity: fq(l.runningQuantity),
        runningUnitCost: fc(l.runningUnitCost),
        runningValue: fm(l.runningValue),
        notes: m.notes,
        journalEntryId: m.journalEntryId,
      };
    });
    return {
      item: mapItem(row),
      dateFrom,
      dateTo,
      opening: balance(opening),
      lines,
      closing: balance(result.lines[result.lines.length - 1]),
    };
  }

  private async legalEntity(applicationId: string, legalEntityId: string) {
    const entity = await this.prisma.contabilidadLegalEntity.findFirst({
      where: { applicationId, id: legalEntityId },
      select: { id: true, ruc: true, legalName: true },
    });
    if (!entity) throw new Error('Empresa (RUC) no encontrada.');
    return entity;
  }

  async getValuedBalance(
    applicationId: string,
    legalEntityId: string,
    asOf: string,
    periodId?: string | null,
  ): Promise<InventoryValuedBalanceDto> {
    const entity = await this.legalEntity(applicationId, legalEntityId);
    const items = await this.prisma.contabilidadInventoryItem.findMany({
      where: { applicationId, legalEntityId },
      include: itemInclude,
      orderBy: [{ code: 'asc' }],
    });
    const byItem = await this.activeMovementsByItem(
      items.map((i) => i.id),
      asOf,
    );

    const lines: ContabilidadInventoryValuedLineDto[] = [];
    const byAccount = new Map<
      string,
      { accountCode: string; accountName: string; value: number }
    >();
    let total = 0;
    for (const item of items) {
      const result = this.replay(item.costMethod, byItem.get(item.id) ?? []);
      const acc = byAccount.get(item.accountId) ?? {
        accountCode: item.account.code,
        accountName: item.account.name,
        value: 0,
      };
      acc.value += result.value;
      byAccount.set(item.accountId, acc);
      if (
        !item.isActive &&
        Math.abs(result.quantity) < 0.00005 &&
        Math.abs(result.value) < 0.005
      )
        continue;
      total += result.value;
      lines.push({
        itemId: item.id,
        itemCode: item.code,
        description: item.description,
        accountId: item.accountId,
        accountCode: item.account.code,
        accountName: item.account.name,
        unit: item.unit,
        costMethod: item.costMethod,
        costMethodLabel:
          CONTABILIDAD_INVENTORY_COST_METHOD_LABELS[item.costMethod] ??
          item.costMethod,
        quantityOnHand: fq(result.quantity),
        avgUnitCost: fc(result.unitCost),
        valuedBalance: fm(result.value),
      });
    }

    const ledger = await new ContabilidadPrismaLedgerReader(
      this.prisma,
      applicationId,
      legalEntityId,
    ).totals({ dateFrom: null, dateTo: asOf });
    const comparison = [...byAccount.entries()]
      .map(([accountId, a]) => {
        const t = ledger.get(accountId) ?? { debit: 0, credit: 0 };
        const ledgerBalance = roundMoney(t.debit - t.credit);
        return {
          accountId,
          accountCode: a.accountCode,
          accountName: a.accountName,
          inventoryValue: fm(a.value),
          ledgerBalance: fm(ledgerBalance),
          difference: fm(roundMoney(a.value) - ledgerBalance),
        };
      })
      .sort((a, b) => a.accountCode.localeCompare(b.accountCode));

    return {
      legalEntityId: entity.id,
      ruc: entity.ruc,
      legalName: entity.legalName,
      periodId: periodId ?? null,
      asOf,
      label: `Al ${asOf.split('-').reverse().join('/')}`,
      lines,
      totalValue: fm(total),
      byAccount: comparison,
    };
  }

  async getFormat131(
    applicationId: string,
    periodId: string,
    itemId?: string | null,
  ): Promise<InventoryFormat131Dto> {
    const period = await this.prisma.contabilidadPeriod.findFirst({
      where: { applicationId, id: periodId },
      select: { id: true, year: true, month: true, legalEntityId: true },
    });
    if (!period) throw new Error('Periodo contable no encontrado.');
    const entity = await this.legalEntity(applicationId, period.legalEntityId);
    const items = await this.prisma.contabilidadInventoryItem.findMany({
      where: {
        applicationId,
        legalEntityId: period.legalEntityId,
        ...(itemId ? { id: itemId } : {}),
      },
      orderBy: [{ code: 'asc' }],
    });
    const asOf = contabilidadPeriodLastDay(period.year, period.month);
    const byItem = await this.activeMovementsByItem(
      items.map((i) => i.id),
      asOf,
    );
    const lines = buildFormat131Lines({
      year: period.year,
      month: period.month,
      items: items.map((i) => ({
        id: i.id,
        code: i.code,
        description: i.description,
        unit: i.unit,
        stockType: i.stockType,
        costMethod: i.costMethod,
        movements: (byItem.get(i.id) ?? []).map(
          (m): Format131MovementInput => ({
            ...toFact(m),
            reason: movementMeta(m).reason,
            operationType: m.operationType,
            documentType: m.documentType,
            documentSeries: m.documentSeries,
            documentNumber: m.documentNumber,
          }),
        ),
      })),
    });

    let totalIn = 0;
    let totalOut = 0;
    const closingByItem = new Map<string, number>();
    for (const l of lines) {
      if (!l.isOpening) {
        totalIn += l.totalCostIn;
        totalOut += l.totalCostOut;
      }
      closingByItem.set(l.itemId, l.totalCostBalance);
    }
    const closing = [...closingByItem.values()].reduce((s, v) => s + v, 0);

    return {
      legalEntityId: entity.id,
      ruc: entity.ruc,
      legalName: entity.legalName,
      periodId: period.id,
      year: period.year,
      month: period.month,
      periodLabel: contabilidadPeriodLabel(period.year, period.month),
      lines: lines.map((l) => ({
        itemId: l.itemId,
        movementId: l.movementId,
        period: l.period,
        correlative: l.correlative,
        establishmentCode: l.establishmentCode,
        catalogCode: l.catalogCode,
        stockType: l.stockType,
        itemCode: l.itemCode,
        itemDescription: l.itemDescription,
        unitCode: l.unitCode,
        valuationMethod: l.valuationMethod,
        documentDate: l.documentDate,
        documentType: l.documentType,
        documentSeries: l.documentSeries,
        documentNumber: l.documentNumber,
        operationType: l.operationType,
        operationTypeLabel:
          CONTABILIDAD_INVENTORY_OPERATION_TYPE_LABELS[l.operationType] ??
          l.operationType,
        qtyIn: fq(l.qtyIn),
        unitCostIn: fc(l.unitCostIn),
        totalCostIn: fm(l.totalCostIn),
        qtyOut: fq(l.qtyOut),
        unitCostOut: fc(l.unitCostOut),
        totalCostOut: fm(l.totalCostOut),
        qtyBalance: fq(l.qtyBalance),
        unitCostBalance: fc(l.unitCostBalance),
        totalCostBalance: fm(l.totalCostBalance),
        isOpening: l.isOpening,
      })),
      totals: {
        totalCostIn: fm(totalIn),
        totalCostOut: fm(totalOut),
        closingValue: fm(closing),
      },
    };
  }
}
