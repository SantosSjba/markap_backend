export const CONTABILIDAD_INVENTORY_REPOSITORY = Symbol(
  'ContabilidadInventoryRepository',
);

export interface ContabilidadInventoryItemDto {
  id: string;
  legalEntityId: string;
  code: string;
  description: string;
  accountId: string;
  accountCode: string;
  accountName: string;
  unit: string;
  /** Unidad de medida SUNAT (tabla 6). */
  unitCode: string;
  /** Tipo de existencia SUNAT (tabla 5). */
  stockType: string;
  stockTypeLabel: string;
  costMethod: string;
  costMethodLabel: string;
  quantityOnHand: string;
  /** Costo unitario del saldo (valor / cantidad). */
  avgUnitCost: string;
  valuedBalance: string;
  /** Stock mínimo (4 decimales) o null si no se controla. */
  minStock: string | null;
  /** OUT sin stock · LOW bajo mínimo · OK con stock. */
  stockStatus: 'OUT' | 'LOW' | 'OK';
  stockStatusLabel: string;
  /** Cantidad por debajo del mínimo (incluye agotados con mínimo > 0). */
  belowMinStock: boolean;
  isActive: boolean;
  /** Con movimientos el método de costeo y la cuenta ya no se pueden cambiar. */
  hasMovements: boolean;
}

export interface ContabilidadInventoryMovementDto {
  id: string;
  itemId: string;
  itemCode: string;
  itemDescription: string;
  periodId: string;
  movementType: string;
  movementTypeLabel: string;
  /** Entrada (IN) o salida (OUT) efectiva. */
  direction: 'IN' | 'OUT';
  reason: string;
  reasonLabel: string;
  /** Tipo de operación SUNAT (tabla 12). */
  operationType: string;
  operationTypeLabel: string;
  movementDate: string;
  quantity: string;
  unitCost: string;
  totalAmount: string;
  offsetType: string | null;
  offsetTypeLabel: string | null;
  documentType: string | null;
  documentSeries: string | null;
  documentNumber: string | null;
  notes: string | null;
  journalEntryId: string | null;
  status: string;
  statusLabel: string;
  annulledAt: string | null;
  annulReason: string | null;
  reversalJournalEntryId: string | null;
  /** Saldo del kárdex después del movimiento (null si está anulado). */
  runningQuantity: string | null;
  runningValue: string | null;
  runningUnitCost: string | null;
  createdAt: string;
}

export interface ContabilidadInventoryKardexLineDto {
  id: string;
  movementDate: string;
  movementType: string;
  direction: 'IN' | 'OUT';
  reason: string;
  reasonLabel: string;
  operationType: string;
  documentType: string | null;
  documentSeries: string | null;
  documentNumber: string | null;
  qtyIn: string;
  unitCostIn: string;
  totalIn: string;
  qtyOut: string;
  unitCostOut: string;
  totalOut: string;
  /** Compatibilidad: cantidad con signo, costo y total del movimiento. */
  quantity: string;
  unitCost: string;
  totalAmount: string;
  runningQuantity: string;
  runningUnitCost: string;
  runningValue: string;
  notes: string | null;
  journalEntryId: string | null;
}

export interface InventoryBalanceDto {
  quantity: string;
  unitCost: string;
  value: string;
}

export interface ContabilidadInventoryKardexDto {
  item: ContabilidadInventoryItemDto;
  dateFrom: string | null;
  dateTo: string | null;
  opening: InventoryBalanceDto;
  lines: ContabilidadInventoryKardexLineDto[];
  closing: InventoryBalanceDto;
}

export interface ContabilidadInventoryValuedLineDto {
  itemId: string;
  itemCode: string;
  description: string;
  accountId: string;
  accountCode: string;
  accountName: string;
  unit: string;
  costMethod: string;
  costMethodLabel: string;
  quantityOnHand: string;
  avgUnitCost: string;
  valuedBalance: string;
}

export interface InventoryAccountComparisonDto {
  accountId: string;
  accountCode: string;
  accountName: string;
  /** Valor según kárdex. */
  inventoryValue: string;
  /** Saldo contable de la cuenta a la misma fecha. */
  ledgerBalance: string;
  difference: string;
}

export interface InventoryValuedBalanceDto {
  legalEntityId: string;
  ruc: string;
  legalName: string;
  periodId: string | null;
  asOf: string;
  label: string;
  lines: ContabilidadInventoryValuedLineDto[];
  totalValue: string;
  byAccount: InventoryAccountComparisonDto[];
}

export interface InventoryFormat131LineDto {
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
  operationTypeLabel: string;
  qtyIn: string;
  unitCostIn: string;
  totalCostIn: string;
  qtyOut: string;
  unitCostOut: string;
  totalCostOut: string;
  qtyBalance: string;
  unitCostBalance: string;
  totalCostBalance: string;
  isOpening: boolean;
}

export interface InventoryFormat131Dto {
  legalEntityId: string;
  ruc: string;
  legalName: string;
  periodId: string;
  year: number;
  month: number;
  periodLabel: string;
  lines: InventoryFormat131LineDto[];
  totals: {
    totalCostIn: string;
    totalCostOut: string;
    closingValue: string;
  };
}

export interface ListInventoryItemsFilters {
  legalEntityId?: string;
  search?: string;
  activeOnly?: boolean;
  accountId?: string;
  /** OUT sin stock · LOW bajo mínimo (incluye agotados con mínimo) · OK. */
  stockStatus?: 'OUT' | 'LOW' | 'OK';
}

export interface InventoryItemsSummaryDto {
  total: number;
  /** Ítems activos sin stock. */
  outOfStock: number;
  /** Ítems activos por debajo de su stock mínimo. */
  belowMinStock: number;
  /** Valor total del inventario listado (S/). */
  valuedTotal: string;
}

export interface ListInventoryMovementsFilters {
  legalEntityId?: string;
  periodId?: string;
  itemId?: string;
  movementType?: string;
  reason?: string;
  status?: string;
  dateFrom?: string;
  dateTo?: string;
}

export interface CreateInventoryItemInput {
  code: string;
  description: string;
  accountId: string;
  legalEntityId?: string;
  unit?: string;
  stockType?: string;
  costMethod?: string;
  minStock?: number | string | null;
}

export interface UpdateInventoryItemInput {
  description?: string;
  accountId?: string;
  unit?: string;
  stockType?: string;
  costMethod?: string;
  minStock?: number | string | null;
  isActive?: boolean;
}

export interface CreateInventoryMovementInput {
  itemId: string;
  /** Opcional: si se indica, debe ser el periodo de la fecha del movimiento. */
  periodId?: string | null;
  movementType: string;
  reason?: string | null;
  movementDate: string;
  quantity: number | string;
  unitCost?: number | string;
  offsetType?: string;
  documentType?: string | null;
  documentSeries?: string | null;
  documentNumber?: string | null;
  notes?: string | null;
}

export interface AnnulInventoryMovementInput {
  reason: string;
}

export interface ContabilidadInventoryRepository {
  listItems(
    applicationId: string,
    filters: ListInventoryItemsFilters,
  ): Promise<{
    items: ContabilidadInventoryItemDto[];
    /** Resumen sin el filtro de estado de stock (para los KPI). */
    summary: InventoryItemsSummaryDto;
  }>;

  getItem(
    applicationId: string,
    id: string,
  ): Promise<ContabilidadInventoryItemDto | null>;

  createItem(
    applicationId: string,
    input: CreateInventoryItemInput & { legalEntityId: string },
  ): Promise<ContabilidadInventoryItemDto>;

  updateItem(
    applicationId: string,
    id: string,
    input: UpdateInventoryItemInput,
  ): Promise<ContabilidadInventoryItemDto>;

  listMovements(
    applicationId: string,
    filters: ListInventoryMovementsFilters,
  ): Promise<{ movements: ContabilidadInventoryMovementDto[] }>;

  createMovement(
    applicationId: string,
    input: CreateInventoryMovementInput,
    createdBy?: string | null,
  ): Promise<ContabilidadInventoryMovementDto>;

  /** Anula el último movimiento vigente del ítem y revierte su asiento. */
  annulMovement(
    applicationId: string,
    id: string,
    input: AnnulInventoryMovementInput,
    userId?: string | null,
  ): Promise<ContabilidadInventoryMovementDto>;

  getKardex(
    applicationId: string,
    itemId: string,
    window?: { dateFrom?: string | null; dateTo?: string | null },
  ): Promise<ContabilidadInventoryKardexDto>;

  /** Valorizado a una fecha (fin del periodo) con cuadre contra la contabilidad. */
  getValuedBalance(
    applicationId: string,
    legalEntityId: string,
    asOf: string,
    periodId?: string | null,
  ): Promise<InventoryValuedBalanceDto>;

  /** Formato 13.1 del periodo. */
  getFormat131(
    applicationId: string,
    periodId: string,
    itemId?: string | null,
  ): Promise<InventoryFormat131Dto>;
}
