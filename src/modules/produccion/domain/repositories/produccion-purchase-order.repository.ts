export const PRODUCCION_PURCHASE_ORDER_REPOSITORY = Symbol(
  'ProduccionPurchaseOrderRepository',
);

export type ProduccionPurchaseOrderStatus =
  | 'DRAFT'
  | 'SENT'
  | 'PARTIAL'
  | 'RECEIVED'
  | 'CANCELLED';

export interface ProduccionPurchaseOrderLineDto {
  id: string;
  materialId: string;
  materialCode: string;
  materialName: string;
  unit: string;
  quantityOrdered: number;
  quantityReceived: number;
  quantityPending: number;
  unitPrice: number;
  lineTotal: number;
}

export interface ProduccionPurchaseOrderListItem {
  id: string;
  code: string;
  status: ProduccionPurchaseOrderStatus;
  supplierId: string;
  supplierName: string;
  orderedAt: string;
  expectedAt: string | null;
  linesCount: number;
  currency: string;
  exchangeRate: number | null;
  igvEnabled: boolean;
  workOrderId: string | null;
  /** Totales en la moneda de la OC. */
  subtotal: number;
  igv: number;
  total: number;
  /** Alias de `total` (compatibilidad). */
  totalAmount: number;
  legacyCode: string | null;
  updatedAt: string;
}

export interface ProduccionPurchaseOrderDetail {
  id: string;
  code: string;
  status: ProduccionPurchaseOrderStatus;
  supplierId: string;
  supplierName: string;
  supplierRuc: string;
  orderedAt: string;
  expectedAt: string | null;
  notes: string | null;
  lines: ProduccionPurchaseOrderLineDto[];
  currency: string;
  exchangeRate: number | null;
  igvEnabled: boolean;
  igvPercent: number;
  workOrderId: string | null;
  /** Totales en la moneda de la OC. */
  subtotal: number;
  igv: number;
  total: number;
  /** Alias de `total` (compatibilidad). */
  totalAmount: number;
  legacyCode: string | null;
  updatedAt: string;
}

export interface CreateProduccionPurchaseOrderLinePayload {
  materialId: string;
  quantityOrdered: number;
  unitPrice: number;
}

export interface CreateProduccionPurchaseOrderPayload {
  supplierId: string;
  orderedAt?: string;
  expectedAt?: string | null;
  notes?: string | null;
  /** PEN | USD | EUR; por defecto la moneda del proveedor o la base. */
  currency?: string | null;
  /** Unidades de base por 1 unidad de la moneda de la OC. Obligatorio si currency ≠ base. */
  exchangeRate?: number | null;
  igvEnabled?: boolean | null;
  workOrderId?: string | null;
  lines: CreateProduccionPurchaseOrderLinePayload[];
}

/** Payload ya resuelto por el caso de uso (código y moneda normalizados). */
export interface CreateProduccionPurchaseOrderInput extends Omit<
  CreateProduccionPurchaseOrderPayload,
  'currency' | 'exchangeRate' | 'igvEnabled'
> {
  code: string;
  currency: string;
  exchangeRate: number | null;
  igvEnabled: boolean;
}

export interface UpdateProduccionPurchaseOrderPayload {
  supplierId?: string;
  orderedAt?: string;
  expectedAt?: string | null;
  notes?: string | null;
  currency?: string | null;
  exchangeRate?: number | null;
  igvEnabled?: boolean | null;
  workOrderId?: string | null;
  lines?: CreateProduccionPurchaseOrderLinePayload[];
}

export interface ReceiveProduccionPurchaseOrderLinePayload {
  lineId: string;
  quantity: number;
}

export interface ReceiveProduccionPurchaseOrderPayload {
  lines: ReceiveProduccionPurchaseOrderLinePayload[];
  notes?: string | null;
}

export interface ListProduccionPurchaseOrdersFilters {
  applicationSlug: string;
  page: number;
  limit: number;
  search?: string;
  status?: ProduccionPurchaseOrderStatus;
  supplierId?: string;
  currency?: string;
}

export interface ListProduccionPurchaseOrdersResult {
  data: ProduccionPurchaseOrderListItem[];
  total: number;
  page: number;
  limit: number;
}

export interface ProduccionPurchaseOrderRepository {
  list(
    filters: ListProduccionPurchaseOrdersFilters,
  ): Promise<ListProduccionPurchaseOrdersResult>;
  findById(
    id: string,
    applicationSlug?: string,
  ): Promise<ProduccionPurchaseOrderDetail | null>;
  codeExists(applicationId: string, code: string): Promise<boolean>;
  /** Valida líneas, proveedor, materiales y OT sin escribir (antes de consumir un correlativo). */
  validateCreate(
    applicationId: string,
    payload: CreateProduccionPurchaseOrderPayload,
  ): Promise<void>;
  create(
    applicationId: string,
    input: CreateProduccionPurchaseOrderInput,
  ): Promise<ProduccionPurchaseOrderDetail>;
  update(
    id: string,
    payload: UpdateProduccionPurchaseOrderPayload,
  ): Promise<ProduccionPurchaseOrderDetail>;
  send(id: string): Promise<ProduccionPurchaseOrderDetail>;
  receive(
    id: string,
    payload: ReceiveProduccionPurchaseOrderPayload,
  ): Promise<ProduccionPurchaseOrderDetail>;
  cancel(id: string): Promise<ProduccionPurchaseOrderDetail>;
  delete(id: string): Promise<void>;
}
