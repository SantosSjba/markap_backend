import type { ProduccionCurrencyCode } from './produccion-config.repository';

export const PRODUCCION_QUOTATION_REPOSITORY = Symbol(
  'ProduccionQuotationRepository',
);
export const PRODUCCION_ORDER_REPOSITORY = Symbol('ProduccionOrderRepository');
export const PRODUCCION_DELIVERY_REPOSITORY = Symbol(
  'ProduccionDeliveryRepository',
);

export type ProduccionQuotationStatus =
  | 'DRAFT'
  | 'SENT'
  | 'ACCEPTED'
  | 'REJECTED';
export type ProduccionOrderStatus =
  | 'PENDING'
  | 'CONFIRMED'
  | 'IN_PRODUCTION'
  | 'READY'
  | 'DELIVERED'
  | 'CANCELLED';
export type ProduccionDeliveryStatus = 'SCHEDULED' | 'DELIVERED' | 'CANCELLED';

export type ProduccionQuotationViewStatus =
  | ProduccionQuotationStatus
  | 'EXPIRED';
export type ProduccionSalesLineKind = 'CATALOG' | 'CUSTOM';

/** Línea de cotización tal como está guardada (montos en moneda de la cotización; est* en base). */
export interface ProduccionQuotationLineRecord {
  id: string;
  kind: ProduccionSalesLineKind;
  furnitureId: string;
  furnitureCode: string;
  furnitureName: string;
  furnitureIsCustom: boolean;
  description: string;
  dimensionsText: string | null;
  quantity: number;
  unitPrice: number;
  discountPercent: number | null;
  utilityPercent: number | null;
  notes: string | null;
  sortOrder: number;
  estMaterialsUnitCost: number | null;
  estLaborUnitCost: number | null;
  estExtrasUnitCost: number | null;
  estimatedUnitCost: number | null;
  estimateBackfilled: boolean;
}

/** Cotización tal como está guardada (estado real de BD, sin EXPIRED virtual). */
export interface ProduccionQuotationRecord {
  id: string;
  applicationId: string;
  code: string;
  legacyCode: string | null;
  status: ProduccionQuotationStatus;
  clientId: string;
  clientName: string;
  validUntil: string | null;
  sentAt: string | null;
  acceptedAt: string | null;
  rejectedAt: string | null;
  rejectionReason: string | null;
  notes: string | null;
  currency: ProduccionCurrencyCode;
  exchangeRate: number | null;
  discountAmount: number;
  igvEnabled: boolean;
  igvPercent: number;
  depositPercent: number;
  leadTimeDays: number;
  deliveryTerms: string | null;
  version: number;
  parentQuotationId: string | null;
  parentQuotationCode: string | null;
  orderId: string | null;
  orderCode: string | null;
  createdAt: string;
  updatedAt: string;
  lines: ProduccionQuotationLineRecord[];
}

export interface ProduccionDocumentTotalsDto {
  grossSubtotal: number;
  subtotal: number;
  igv: number;
  total: number;
  suggestedDeposit: number;
}

export interface ProduccionQuotationLineView {
  id: string;
  kind: ProduccionSalesLineKind;
  furnitureId: string;
  furnitureCode: string;
  furnitureName: string;
  furnitureIsCustom: boolean;
  description: string;
  dimensionsText: string | null;
  quantity: number;
  unitPrice: number;
  discountPercent: number | null;
  utilityPercent: number | null;
  notes: string | null;
  sortOrder: number;
  /** Congelado si existe; si no, costeo vigente del mueble (base). */
  estimatedUnitCost: number | null;
  estMaterialsUnitCost: number | null;
  estLaborUnitCost: number | null;
  estExtrasUnitCost: number | null;
  isEstimateFrozen: boolean;
  estimateBackfilled: boolean;
  /** En moneda de la cotización; null si falta TC. */
  suggestedUnitPrice: number | null;
  lineSubtotal: number;
  /** Alias de lineSubtotal (compatibilidad). */
  lineTotal: number;
}

export interface ProduccionQuotationDetail {
  id: string;
  code: string;
  legacyCode: string | null;
  status: ProduccionQuotationViewStatus;
  isExpired: boolean;
  clientId: string;
  clientName: string;
  validUntil: string | null;
  sentAt: string | null;
  acceptedAt: string | null;
  rejectedAt: string | null;
  rejectionReason: string | null;
  notes: string | null;
  currency: ProduccionCurrencyCode;
  baseCurrency: ProduccionCurrencyCode;
  exchangeRate: number | null;
  discountAmount: number;
  igvEnabled: boolean;
  igvPercent: number;
  depositPercent: number;
  leadTimeDays: number;
  deliveryTerms: string | null;
  version: number;
  parentQuotationId: string | null;
  parentQuotationCode: string | null;
  orderId: string | null;
  orderCode: string | null;
  lines: ProduccionQuotationLineView[];
  totals: ProduccionDocumentTotalsDto;
  /** Alias de totals.total (compatibilidad). */
  totalAmount: number;
  /** Base: subtotal×TC − Σ qty×estimatedUnitCost; null si falta TC o algún costo. */
  estimatedMargin: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProduccionQuotationListItem {
  id: string;
  code: string;
  legacyCode: string | null;
  status: ProduccionQuotationViewStatus;
  isExpired: boolean;
  clientId: string;
  clientName: string;
  currency: ProduccionCurrencyCode;
  validUntil: string | null;
  sentAt: string | null;
  acceptedAt: string | null;
  rejectionReason: string | null;
  version: number;
  parentQuotationId: string | null;
  orderId: string | null;
  linesCount: number;
  total: number;
  /** Alias de total (compatibilidad). */
  totalAmount: number;
  updatedAt: string;
}

export interface ListProduccionQuotationsFilters {
  applicationSlug: string;
  page: number;
  limit: number;
  search?: string;
  status?: ProduccionQuotationViewStatus;
  clientId?: string;
  currency?: ProduccionCurrencyCode;
  furnitureId?: string;
}

export interface ListProduccionQuotationsResult {
  data: ProduccionQuotationListItem[];
  total: number;
  page: number;
  limit: number;
}

/** Consulta al repositorio: el estado EXPIRED ya traducido a SENT + vigencia. */
export interface ProduccionQuotationListQuery {
  applicationSlug: string;
  page: number;
  limit: number;
  search?: string;
  status?: ProduccionQuotationStatus;
  /** 'expired' = validUntil < hoy; 'current' = sin vigencia o validUntil ≥ hoy. */
  expiry?: 'expired' | 'current';
  /** Hoy en Lima (`YYYY-MM-DD`), referencia para `expiry`. */
  todayIso: string;
  clientId?: string;
  currency?: ProduccionCurrencyCode;
  furnitureId?: string;
}

export interface ProduccionQuotationHeaderWrite {
  clientId: string;
  currency: ProduccionCurrencyCode;
  exchangeRate: number | null;
  /** `YYYY-MM-DD` o ISO. */
  validUntil: string | null;
  discountAmount: number;
  igvEnabled: boolean;
  igvPercent: number;
  depositPercent: number;
  leadTimeDays: number;
  deliveryTerms: string | null;
  notes: string | null;
}

export interface ProduccionQuotationLineWrite {
  kind: ProduccionSalesLineKind;
  /** null solo cuando se crea la ficha a medida en la misma operación. */
  furnitureId: string | null;
  description: string;
  dimensionsText: string | null;
  quantity: number;
  unitPrice: number;
  discountPercent: number | null;
  utilityPercent: number | null;
  notes: string | null;
  sortOrder: number;
}

/** Ficha privada (`isCustom=true`) creada al agregar una línea CUSTOM. */
export interface ProduccionCustomFurnitureWrite {
  code: string;
  name: string;
  category: string;
  description: string | null;
  widthCm: number | null;
  depthCm: number | null;
  heightCm: number | null;
  finish: string | null;
  material: string | null;
  customClientName: string;
  referencePrice: number;
  referencePriceCurrency: ProduccionCurrencyCode;
}

export interface ProduccionSalesClient {
  id: string;
  fullName: string;
  documentNumber: string;
  legalRepresentativeName: string | null;
}

export interface ProduccionSalesFurniture {
  id: string;
  code: string;
  name: string;
  isCustom: boolean;
  widthCm: number | null;
  depthCm: number | null;
  heightCm: number | null;
}

export interface ProduccionLineEstimateWrite {
  lineId: string;
  materials: number;
  labor: number;
  extras: number;
  total: number;
}

export interface ProduccionOrderLineFromQuotation {
  kind: ProduccionSalesLineKind;
  furnitureId: string;
  description: string;
  dimensionsText: string | null;
  quantity: number;
  unitPrice: number;
  discountPercent: number | null;
  utilityPercent: number | null;
  notes: string | null;
  sortOrder: number;
  estMaterialsUnitCost: number | null;
  estLaborUnitCost: number | null;
  estExtrasUnitCost: number | null;
  estimatedUnitCost: number | null;
  estimateBackfilled: boolean;
}

export interface ProduccionOrderFromQuotationInput {
  applicationId: string;
  clientId: string;
  quotationId: string;
  code: string;
  notes: string | null;
  currency: ProduccionCurrencyCode;
  exchangeRate: number | null;
  discountAmount: number;
  igvEnabled: boolean;
  igvPercent: number;
  depositPercent: number;
  /** `YYYY-MM-DD`. */
  promisedDeliveryAt: string | null;
  lines: ProduccionOrderLineFromQuotation[];
}

export interface ProduccionQuotationAcceptInput {
  acceptedAt: Date;
  estimates: ProduccionLineEstimateWrite[];
  order: ProduccionOrderFromQuotationInput | null;
  /** Otras versiones abiertas (DRAFT/SENT) de la misma cadena que pasan a REJECTED. */
  supersede?: { ids: string[]; reason: string } | null;
}

export interface ProduccionQuotationVersionInput {
  applicationId: string;
  code: string;
  version: number;
  header: ProduccionQuotationHeaderWrite;
  /** Fichas a medida a clonar (copia profunda) con su nuevo código MED. */
  customClones: { sourceFurnitureId: string; code: string }[];
}

export interface ProduccionQuotationRepository {
  list(
    query: ProduccionQuotationListQuery,
  ): Promise<{ data: ProduccionQuotationRecord[]; total: number }>;
  findRecord(
    id: string,
    applicationSlug?: string,
  ): Promise<ProduccionQuotationRecord | null>;
  findClient(
    applicationId: string,
    clientId: string,
  ): Promise<ProduccionSalesClient | null>;
  findFurniture(
    applicationId: string,
    furnitureId: string,
  ): Promise<ProduccionSalesFurniture | null>;
  quotationCodeExists(applicationId: string, code: string): Promise<boolean>;
  furnitureCodeExists(applicationId: string, code: string): Promise<boolean>;
  orderCodeExists(applicationId: string, code: string): Promise<boolean>;
  create(
    applicationId: string,
    data: ProduccionQuotationHeaderWrite & { code: string },
  ): Promise<string>;
  /** Escrituras de borrador: la condición DRAFT va en la escritura; si no, 409. */
  updateHeader(
    id: string,
    patch: Partial<ProduccionQuotationHeaderWrite>,
  ): Promise<void>;
  /** Con `custom` crea la ficha privada (originQuotationId = quotationId) en la misma transacción. */
  addLine(
    quotationId: string,
    line: ProduccionQuotationLineWrite,
    custom?: ProduccionCustomFurnitureWrite,
  ): Promise<string>;
  updateLine(
    quotationId: string,
    lineId: string,
    patch: Partial<Omit<ProduccionQuotationLineWrite, 'kind' | 'sortOrder'>>,
  ): Promise<void>;
  /** Borra la línea y su ficha a medida si ya nadie la usa. */
  deleteLine(quotationId: string, lineId: string): Promise<void>;
  reorderLines(quotationId: string, lineIds: string[]): Promise<void>;
  markSent(id: string, sentAt: Date): Promise<void>;
  reject(id: string, data: { rejectedAt: Date; reason: string }): Promise<void>;
  /** Congela est*, marca ACCEPTED y opcionalmente crea el pedido: una transacción. */
  accept(
    id: string,
    input: ProduccionQuotationAcceptInput,
  ): Promise<{ orderId: string | null }>;
  createOrder(order: ProduccionOrderFromQuotationInput): Promise<string>;
  /** Varias cotizaciones por id (una consulta). */
  findRecords(ids: string[]): Promise<ProduccionQuotationRecord[]>;
  /** Todas las versiones de la cadena (misma raíz por parentQuotationId), incluida la dada. */
  findVersionChain(
    id: string,
  ): Promise<{ id: string; code: string; status: ProduccionQuotationStatus }[]>;
  /** Copia cabecera y líneas en DRAFT; clona las fichas a medida. Una transacción. */
  createVersion(
    sourceId: string,
    input: ProduccionQuotationVersionInput,
  ): Promise<string>;
  /** Borra la cotización y sus fichas a medida no usadas en pedidos. */
  delete(id: string): Promise<void>;
}

// ─── Pedidos ────────────────────────────────────────────────────────────────

export type ProduccionPaymentKind =
  | 'DEPOSIT'
  | 'PARTIAL'
  | 'BALANCE'
  | 'REFUND';
export type ProduccionPaymentStatus = 'PAID' | 'VOID';
export type ProduccionDeliveryType = 'DELIVERY' | 'PICKUP' | 'INSTALLATION';

/** Línea de pedido tal como está guardada (montos en moneda del pedido; est* y actualUnitCost en base). */
export interface ProduccionOrderLineRecord {
  id: string;
  kind: ProduccionSalesLineKind;
  furnitureId: string;
  furnitureCode: string;
  furnitureName: string;
  furnitureIsCustom: boolean;
  description: string;
  dimensionsText: string | null;
  quantity: number;
  unitPrice: number;
  discountPercent: number | null;
  utilityPercent: number | null;
  notes: string | null;
  sortOrder: number;
  estMaterialsUnitCost: number | null;
  estLaborUnitCost: number | null;
  estExtrasUnitCost: number | null;
  estimatedUnitCost: number | null;
  estimateBackfilled: boolean;
  fromStock: boolean;
  actualUnitCost: number | null;
}

export interface ProduccionOrderPaymentRecord {
  id: string;
  orderId: string;
  kind: ProduccionPaymentKind;
  amount: number;
  currency: ProduccionCurrencyCode;
  paidAt: string;
  methodCode: string | null;
  reference: string | null;
  archivoId: string | null;
  notes: string | null;
  status: ProduccionPaymentStatus;
  createdAt: string;
  updatedAt: string;
}

/** Cantidad de una línea de entrega con el estado de su entrega (para entregado / pendiente). */
export interface ProduccionOrderDeliveredLine {
  deliveryId: string;
  orderLineId: string;
  quantity: number;
  status: ProduccionDeliveryStatus;
}

export interface ProduccionOrderRecord {
  id: string;
  applicationId: string;
  code: string;
  legacyCode: string | null;
  status: ProduccionOrderStatus;
  clientId: string;
  clientName: string;
  quotationId: string | null;
  quotationCode: string | null;
  workOrderId: string | null;
  workOrderCode: string | null;
  workOrderStatus: string | null;
  workOrderProgressPercent: number | null;
  currency: ProduccionCurrencyCode;
  exchangeRate: number | null;
  discountAmount: number;
  igvEnabled: boolean;
  igvPercent: number;
  depositPercent: number;
  promisedDeliveryAt: string | null;
  orderedAt: string;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  lines: ProduccionOrderLineRecord[];
  payments: ProduccionOrderPaymentRecord[];
  deliveryLines: ProduccionOrderDeliveredLine[];
}

export interface ProduccionOrderBalanceDto {
  paid: number;
  pending: number;
  paidPercent: number;
}

export interface ProduccionOrderLineView extends ProduccionOrderLineRecord {
  /** Σ entregas DELIVERED. */
  deliveredQty: number;
  /** Σ entregas SCHEDULED. */
  scheduledQty: number;
  /** Disponible para nuevas entregas: cantidad − entregado − programado (≥ 0). */
  pendingQty: number;
  lineSubtotal: number;
  /** Alias de lineSubtotal (compatibilidad). */
  lineTotal: number;
}

export interface ProduccionOrderDetail {
  id: string;
  code: string;
  legacyCode: string | null;
  status: ProduccionOrderStatus;
  isOverdue: boolean;
  clientId: string;
  clientName: string;
  quotationId: string | null;
  quotationCode: string | null;
  quotation: { id: string; code: string } | null;
  workOrderId: string | null;
  workOrderCode: string | null;
  workOrder: {
    id: string;
    code: string;
    status: string | null;
    progressPercent: number | null;
  } | null;
  currency: ProduccionCurrencyCode;
  baseCurrency: ProduccionCurrencyCode;
  exchangeRate: number | null;
  discountAmount: number;
  igvEnabled: boolean;
  igvPercent: number;
  depositPercent: number;
  promisedDeliveryAt: string | null;
  orderedAt: string;
  notes: string | null;
  lines: ProduccionOrderLineView[];
  totals: ProduccionDocumentTotalsDto;
  /** Alias de totals.total (compatibilidad). */
  totalAmount: number;
  balance: ProduccionOrderBalanceDto;
  suggestedDeposit: number;
  /** true si hay al menos un cobro neto (> 0). */
  hasDeposit: boolean;
  /** true cuando todas las líneas están entregadas (entregas DELIVERED). */
  fullyDelivered: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProduccionOrderListItem {
  id: string;
  code: string;
  legacyCode: string | null;
  status: ProduccionOrderStatus;
  isOverdue: boolean;
  clientId: string;
  clientName: string;
  quotationId: string | null;
  quotationCode: string | null;
  workOrderId: string | null;
  workOrderCode: string | null;
  workOrderStatus: string | null;
  currency: ProduccionCurrencyCode;
  promisedDeliveryAt: string | null;
  orderedAt: string;
  linesCount: number;
  total: number;
  /** Alias de total (compatibilidad). */
  totalAmount: number;
  paid: number;
  pending: number;
  paidPercent: number;
  updatedAt: string;
}

export interface ListProduccionOrdersFilters {
  applicationSlug: string;
  page: number;
  limit: number;
  search?: string;
  status?: ProduccionOrderStatus;
  clientId?: string;
  currency?: ProduccionCurrencyCode;
  furnitureId?: string;
  overdue?: boolean;
}

export interface ListProduccionOrdersResult {
  data: ProduccionOrderListItem[];
  total: number;
  page: number;
  limit: number;
}

/** Consulta al repositorio; `overdueBefore` = hoy en Lima (`YYYY-MM-DD`). */
export interface ProduccionOrderListQuery {
  applicationSlug: string;
  page: number;
  limit: number;
  search?: string;
  status?: ProduccionOrderStatus;
  clientId?: string;
  currency?: ProduccionCurrencyCode;
  furnitureId?: string;
  overdueBefore?: string;
}

export interface ProduccionOrderHeaderWrite {
  clientId: string;
  currency: ProduccionCurrencyCode;
  exchangeRate: number | null;
  discountAmount: number;
  igvEnabled: boolean;
  igvPercent: number;
  depositPercent: number;
  /** `YYYY-MM-DD` o ISO. */
  promisedDeliveryAt: string | null;
  /** ISO. */
  orderedAt: string;
  notes: string | null;
}

export interface ProduccionOrderLineWrite {
  kind: ProduccionSalesLineKind;
  /** null solo cuando se crea la ficha a medida en la misma operación. */
  furnitureId: string | null;
  description: string;
  dimensionsText: string | null;
  quantity: number;
  unitPrice: number;
  discountPercent: number | null;
  utilityPercent: number | null;
  notes: string | null;
  sortOrder: number;
  fromStock: boolean;
}

/** Costos que se congelan al confirmar (por línea). */
export interface ProduccionOrderLineCostWrite {
  lineId: string;
  estimate?: {
    materials: number;
    labor: number;
    extras: number;
    total: number;
  };
  actualUnitCost?: number;
}

export type ProduccionOrderLinePatch = Partial<
  Omit<ProduccionOrderLineWrite, 'kind' | 'sortOrder'>
> & { resetCosts?: boolean };

/** Estado de una línea al calcular la confirmación (se compara dentro de la transacción). */
export interface ProduccionOrderLineSnapshot {
  lineId: string;
  furnitureId: string;
  quantity: number;
  fromStock: boolean;
  estimatedUnitCost: number | null;
}

export interface ProduccionOrderFurniture extends ProduccionSalesFurniture {
  finishedStockQty: number;
  finishedStockAvgCost: number;
}

export interface ProduccionOrderPaymentWrite {
  kind: ProduccionPaymentKind;
  amount: number;
  currency: ProduccionCurrencyCode;
  paidAt: string;
  methodCode: string | null;
  reference: string | null;
  archivoId: string | null;
  notes: string | null;
}

export type ProduccionOrderPaymentPatch = Partial<
  Pick<
    ProduccionOrderPaymentWrite,
    'paidAt' | 'methodCode' | 'reference' | 'archivoId' | 'notes'
  >
>;

/** Línea de materiales de la OT del pedido con lo ya consumido de ese material en la OT. */
export interface ProduccionWorkOrderMaterialPlan {
  lines: {
    materialId: string | null;
    description: string;
    unit: string;
    plannedQty: number;
  }[];
  consumptions: { materialId: string; quantity: number }[];
}

export interface ProduccionRequirementMaterial {
  id: string;
  code: string;
  name: string;
  unit: string;
  currentStock: number;
  avgUnitCost: number;
  lastPurchaseCost: number | null;
  defaultSupplier: { id: string; name: string } | null;
}

export interface ProduccionOrderRepository {
  list(
    query: ProduccionOrderListQuery,
  ): Promise<{ data: ProduccionOrderRecord[]; total: number }>;
  findRecord(
    id: string,
    applicationSlug?: string,
  ): Promise<ProduccionOrderRecord | null>;
  findClient(
    applicationId: string,
    clientId: string,
  ): Promise<ProduccionSalesClient | null>;
  findFurniture(
    applicationId: string,
    furnitureId: string,
  ): Promise<ProduccionOrderFurniture | null>;
  orderCodeExists(applicationId: string, code: string): Promise<boolean>;
  furnitureCodeExists(applicationId: string, code: string): Promise<boolean>;
  create(
    applicationId: string,
    data: ProduccionOrderHeaderWrite & { code: string },
  ): Promise<string>;
  /** La condición de estado va en la escritura (`allowed`); si no coincide, 409. */
  updateHeader(
    id: string,
    patch: Partial<ProduccionOrderHeaderWrite>,
    allowed: ProduccionOrderStatus[],
  ): Promise<void>;
  /** Solo PENDING (guarda al escribir). Con `custom` crea la ficha privada (sin originQuotationId). */
  addLine(
    orderId: string,
    line: ProduccionOrderLineWrite,
    custom?: ProduccionCustomFurnitureWrite,
  ): Promise<string>;
  /** Con `resetCosts` limpia est*, estimateBackfilled y actualUnitCost (cambio de mueble). */
  updateLine(
    orderId: string,
    lineId: string,
    patch: ProduccionOrderLinePatch,
  ): Promise<void>;
  /** Borra la línea y su ficha a medida (de pedido directo) si ya nadie la usa. */
  deleteLine(orderId: string, lineId: string): Promise<void>;
  /**
   * PENDING → CONFIRMED con los costos congelados; una transacción que relee las líneas
   * y exige que coincidan con `snapshot` (si cambiaron entretanto, 409).
   */
  confirm(
    id: string,
    input: {
      lines: ProduccionOrderLineCostWrite[];
      snapshot: ProduccionOrderLineSnapshot[];
    },
  ): Promise<void>;
  /**
   * → CANCELLED (si no está DELIVERED ni CANCELLED), reemplaza las notas y cancela
   * sus entregas SCHEDULED en la misma transacción.
   */
  cancel(
    id: string,
    input: { notes: string | null },
  ): Promise<{ cancelledDeliveries: number }>;
  markReady(id: string): Promise<void>;
  delete(id: string): Promise<void>;
  /**
   * Un pedido CANCELLED solo admite REFUND (guarda al escribir; si no, 409).
   * Un REFUND no puede superar el cobro neto vigente (se revalida en la transacción; 400).
   */
  addPayment(
    orderId: string,
    payment: ProduccionOrderPaymentWrite,
  ): Promise<string>;
  updatePayment(
    orderId: string,
    paymentId: string,
    patch: ProduccionOrderPaymentPatch,
  ): Promise<void>;
  /** PAID → VOID (nunca se borra); 409 si ya estaba anulado. */
  voidPayment(
    orderId: string,
    paymentId: string,
    input: { notes: string | null },
  ): Promise<void>;
  findWorkOrderMaterialPlan(
    workOrderId: string,
  ): Promise<ProduccionWorkOrderMaterialPlan>;
  findMaterials(
    applicationId: string,
    materialIds: string[],
  ): Promise<ProduccionRequirementMaterial[]>;
  /** Comprometido en OT PENDING|IN_PROGRESS, excluida la OT dada (la del propio pedido). */
  committedByMaterial(
    materialIds: string[],
    excludeWorkOrderId: string | null,
  ): Promise<Map<string, number>>;
}

// ─── Entregas ───────────────────────────────────────────────────────────────

export interface ProduccionDeliveryLineRecord {
  id: string;
  orderLineId: string;
  furnitureId: string;
  furnitureCode: string;
  furnitureName: string;
  description: string;
  fromStock: boolean;
  quantity: number;
}

export interface ProduccionDeliveryRecord {
  id: string;
  applicationId: string;
  code: string;
  legacyCode: string | null;
  status: ProduccionDeliveryStatus;
  orderId: string;
  orderCode: string;
  orderStatus: ProduccionOrderStatus;
  clientId: string;
  clientName: string;
  deliveryType: ProduccionDeliveryType;
  scheduledAt: string | null;
  deliveredAt: string | null;
  address: string | null;
  contactPhone: string | null;
  recipientName: string | null;
  deliveryCost: number | null;
  /** Moneda del pedido. */
  currency: ProduccionCurrencyCode;
  signedGuideArchivoId: string | null;
  balanceOverrideReason: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  lines: ProduccionDeliveryLineRecord[];
}

export interface ProduccionDeliveryDetail extends ProduccionDeliveryRecord {
  isOverdue: boolean;
  /** «2× Mesa comedor, 1× Silla». */
  linesSummary: string;
}

export interface ProduccionDeliveryListItem {
  id: string;
  code: string;
  legacyCode: string | null;
  status: ProduccionDeliveryStatus;
  isOverdue: boolean;
  orderId: string;
  orderCode: string;
  clientId: string;
  clientName: string;
  deliveryType: ProduccionDeliveryType;
  scheduledAt: string | null;
  deliveredAt: string | null;
  address: string | null;
  recipientName: string | null;
  linesCount: number;
  linesSummary: string;
  updatedAt: string;
}

export interface ListProduccionDeliveriesFilters {
  applicationSlug: string;
  page: number;
  limit: number;
  search?: string;
  status?: ProduccionDeliveryStatus;
  orderId?: string;
  /** `YYYY-MM-DD` (scheduledAt ≥ from). */
  from?: string;
  /** `YYYY-MM-DD` (scheduledAt ≤ to, día completo). */
  to?: string;
  overdue?: boolean;
}

export interface ListProduccionDeliveriesResult {
  data: ProduccionDeliveryListItem[];
  total: number;
  page: number;
  limit: number;
}

export interface ProduccionDeliveryListQuery extends Omit<
  ListProduccionDeliveriesFilters,
  'overdue'
> {
  /** Hoy en Lima: SCHEDULED con scheduledAt < hoy. */
  overdueBefore?: string;
}

export interface ProduccionDeliveryWrite {
  deliveryType: ProduccionDeliveryType;
  scheduledAt: string | null;
  address: string | null;
  contactPhone: string | null;
  recipientName: string | null;
  deliveryCost: number | null;
  notes: string | null;
}

export interface ProduccionDeliveryLineWrite {
  orderLineId: string;
  quantity: number;
}

export interface ProduccionFinishedStockDecrement {
  furnitureId: string;
  furnitureName: string;
  quantity: number;
}

export interface ProduccionMarkDeliveredInput {
  deliveredAt: Date;
  signedGuideArchivoId: string | null;
  balanceOverrideReason: string | null;
  /** Salidas de producto terminado (líneas fromStock); 409 si no alcanza. */
  stockDecrements: ProduccionFinishedStockDecrement[];
  /** El pedido pasa a DELIVERED en la misma transacción. */
  completeOrder: boolean;
}

export interface ProduccionDeliveryRepository {
  list(
    query: ProduccionDeliveryListQuery,
  ): Promise<{ data: ProduccionDeliveryRecord[]; total: number }>;
  findRecord(
    id: string,
    applicationSlug?: string,
  ): Promise<ProduccionDeliveryRecord | null>;
  deliveryCodeExists(applicationId: string, code: string): Promise<boolean>;
  /** Stock terminado actual por mueble. */
  finishedStock(furnitureIds: string[]): Promise<Map<string, number>>;
  create(
    applicationId: string,
    data: ProduccionDeliveryWrite & {
      orderId: string;
      code: string;
      lines: ProduccionDeliveryLineWrite[];
    },
  ): Promise<string>;
  /** Solo SCHEDULED (guarda al escribir); `lines` reemplaza todas las líneas. */
  update(
    id: string,
    patch: Partial<ProduccionDeliveryWrite>,
    lines?: ProduccionDeliveryLineWrite[],
  ): Promise<void>;
  /** SCHEDULED → DELIVERED, descuenta stock terminado y cierra el pedido: una transacción. */
  markDelivered(id: string, input: ProduccionMarkDeliveredInput): Promise<void>;
  cancel(id: string): Promise<void>;
  /** Guarda la guía firmada (archivo ya subido) sin cambiar el estado de la entrega. */
  setSignedGuide(id: string, archivoId: string | null): Promise<void>;
  delete(id: string): Promise<void>;
}
