export const PRODUCCION_MATERIAL_REPOSITORY = Symbol(
  'ProduccionMaterialRepository',
);

export type ProduccionStockMovementType = 'IN' | 'OUT' | 'ADJUST';

export interface ProduccionMaterialListItem {
  id: string;
  code: string;
  name: string;
  category: string;
  unit: string;
  unitCost: number;
  minStockQty: number;
  currentStock: number;
  isActive: boolean;
  isLowStock: boolean;
  /** Costo promedio ponderado (moneda base). */
  avgUnitCost: number;
  lastPurchaseCost: number | null;
  lastPurchaseAt: string | null;
  defaultSupplierId: string | null;
  legacyCode: string | null;
  /** Σ pendiente de consumir en OT PENDING|IN_PROGRESS. */
  committed: number;
  /** currentStock − committed. */
  available: number;
  updatedAt: string;
}

export interface ProduccionMaterialDetail extends ProduccionMaterialListItem {
  notes: string | null;
}

export interface CreateProduccionMaterialPayload {
  code: string;
  name: string;
  category: string;
  unit: string;
  unitCost?: number;
  minStockQty?: number;
  isActive?: boolean;
  notes?: string | null;
  defaultSupplierId?: string | null;
  legacyCode?: string | null;
}

export interface UpdateProduccionMaterialPayload {
  name?: string;
  category?: string;
  unit?: string;
  unitCost?: number;
  minStockQty?: number;
  isActive?: boolean;
  notes?: string | null;
  defaultSupplierId?: string | null;
  legacyCode?: string | null;
}

export interface ListProduccionMaterialsFilters {
  applicationSlug: string;
  page: number;
  limit: number;
  search?: string;
  category?: string;
  isActive?: boolean;
  lowStockOnly?: boolean;
}

export interface ListProduccionMaterialsResult {
  data: ProduccionMaterialListItem[];
  total: number;
  page: number;
  limit: number;
}

export interface ProduccionInventoryStats {
  totalMaterials: number;
  activeMaterials: number;
  lowStockCount: number;
  totalStockValue: number;
}

export interface ProduccionStockMovementDto {
  id: string;
  materialId: string;
  materialCode: string;
  materialName: string;
  movementType: ProduccionStockMovementType;
  quantity: number;
  balanceAfter: number;
  unitCost: number | null;
  reference: string | null;
  notes: string | null;
  /** PURCHASE_RECEIPT | WORK_ORDER | ADJUSTMENT | MANUAL | RETURN */
  sourceType: string;
  sourceId: string | null;
  totalCost: number;
  createdAt: string;
}

/** Respuesta de operaciones de salida/entrada: incluye advertencias (p. ej. stock negativo). */
export interface ProduccionStockMovementResult extends ProduccionStockMovementDto {
  warnings: string[];
}

export interface CreateProduccionStockMovementPayload {
  materialId: string;
  movementType: ProduccionStockMovementType;
  quantity: number;
  unitCost?: number | null;
  reference?: string | null;
  notes?: string | null;
}

export interface ListProduccionStockMovementsFilters {
  applicationSlug: string;
  page: number;
  limit: number;
  materialId?: string;
  movementType?: ProduccionStockMovementType;
  search?: string;
  /** PURCHASE_RECEIPT | WORK_ORDER | ADJUSTMENT | MANUAL | RETURN */
  sourceType?: string;
  /** Día Lima `YYYY-MM-DD` (inclusive) sobre createdAt. */
  from?: string;
  /** Día Lima `YYYY-MM-DD` (inclusive) sobre createdAt. */
  to?: string;
}

export const PRODUCCION_STOCK_SOURCE_TYPES = [
  'PURCHASE_RECEIPT',
  'WORK_ORDER',
  'ADJUSTMENT',
  'MANUAL',
  'RETURN',
] as const;

export interface ProduccionMaterialSupplierInfo {
  supplierId: string;
  supplierName: string;
  ruc: string;
  defaultCurrency: string;
  isActive: boolean;
}

export interface ProduccionMaterialSupplierLinks {
  links: (ProduccionMaterialSupplierInfo & {
    linkId: string;
    supplierSku: string | null;
    notes: string | null;
  })[];
  /** Proveedor por defecto del material (puede no tener vínculo). */
  defaultSupplier: ProduccionMaterialSupplierInfo | null;
}

export interface ProduccionMaterialSupplierItem extends ProduccionMaterialSupplierInfo {
  linkId: string | null;
  supplierSku: string | null;
  notes: string | null;
  isDefault: boolean;
}

export interface ListProduccionStockMovementsResult {
  data: ProduccionStockMovementDto[];
  total: number;
  page: number;
  limit: number;
}

export interface ProduccionMaterialRepository {
  list(
    filters: ListProduccionMaterialsFilters,
  ): Promise<ListProduccionMaterialsResult>;
  getStats(applicationSlug: string): Promise<ProduccionInventoryStats>;
  findById(
    id: string,
    applicationSlug?: string,
  ): Promise<ProduccionMaterialDetail | null>;
  create(
    applicationId: string,
    payload: CreateProduccionMaterialPayload,
  ): Promise<ProduccionMaterialDetail>;
  update(
    id: string,
    payload: UpdateProduccionMaterialPayload,
  ): Promise<ProduccionMaterialDetail>;
  delete(id: string): Promise<void>;
  listMovements(
    filters: ListProduccionStockMovementsFilters,
  ): Promise<ListProduccionStockMovementsResult>;
  createMovement(
    applicationSlug: string,
    payload: CreateProduccionStockMovementPayload,
  ): Promise<ProduccionStockMovementResult>;
  /** Vínculos proveedor–material y proveedor por defecto. */
  listSupplierLinks(
    materialId: string,
  ): Promise<ProduccionMaterialSupplierLinks>;
}
