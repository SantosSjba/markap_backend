import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { ApplicationRepository } from '../../../../identity/domain/repositories/application.repository';
import { APPLICATION_REPOSITORY } from '../../../../identity/domain/repositories/application.repository';
import { PRODUCCION_NUMBERING_SERIES_KEYS } from '../../../domain/constants/produccion-config.defaults';
import { computeDocumentTotals } from '../../../domain/costing/document-totals.calculator';
import type { CostBreakdown } from '../../../domain/costing/furniture-cost.calculator';
import { computeOrderBalance } from '../../../domain/costing/order-balance.calculator';
import {
  PRODUCCION_CONFIG_REPOSITORY,
  type ProduccionAppSettingsDto,
  type ProduccionConfigRepository,
} from '../../../domain/repositories/produccion-config.repository';
import {
  PRODUCCION_FURNITURE_COSTING_REPOSITORY,
  type ProduccionFurnitureCostingRepository,
} from '../../../domain/repositories/produccion-furniture-costing.repository';
import {
  PRODUCCION_ORDER_REPOSITORY,
  type ProduccionOrderDetail,
  type ProduccionOrderListItem,
  type ProduccionOrderRecord,
  type ProduccionOrderRepository,
  type ProduccionSalesClient,
} from '../../../domain/repositories/produccion-sales.repository';
import {
  BALANCE_EPSILON,
  deliveryQuantitiesByLine,
  isFullyDelivered,
  isOrderOverdue,
  ORDER_NOT_PENDING_MESSAGE,
  ORDER_RATE_REQUIRED_MESSAGE,
} from '../../../domain/sales/order-rules';
import { salesLineSubtotal } from '../../../domain/sales/quotation-rules';
import { clientCodeParty } from '../../../domain/utils/produccion-code.util';
import { computeFurnitureCosting } from '../produccion-furniture-costing/produccion-furniture-costing.use-cases';
import {
  allocateProduccionCode,
  assertProduccion,
  seriesPrefix,
  SLUG,
} from './produccion-sales-codes';

/** TC obligatorio (> 0) si la moneda del pedido ≠ base; en moneda base se guarda null. */
export function resolveOrderRate(
  currency: string,
  baseCurrency: string,
  rate: number | null | undefined,
): number | null {
  if (currency === baseCurrency) return null;
  if (rate == null || !Number.isFinite(rate) || rate <= 0)
    throw new BadRequestException(ORDER_RATE_REQUIRED_MESSAGE);
  return rate;
}

/** Balance (moneda del pedido) sobre los pagos PAID; REFUND resta. */
export function orderBalance(record: ProduccionOrderRecord) {
  const totals = computeDocumentTotals({
    lines: record.lines,
    discountAmount: record.discountAmount,
    igvEnabled: record.igvEnabled,
    igvPercent: record.igvPercent,
    depositPercent: record.depositPercent,
  });
  return {
    totals,
    balance: computeOrderBalance(totals.total, record.payments),
  };
}

/**
 * Dependencias compartidas por los casos de uso de pedidos: contexto de la app,
 * códigos `PED`/`MED`, costeo vigente y la vista de detalle / listado.
 */
@Injectable()
export class ProduccionOrdersSupport {
  constructor(
    @Inject(PRODUCCION_ORDER_REPOSITORY)
    readonly repo: ProduccionOrderRepository,
    @Inject(PRODUCCION_FURNITURE_COSTING_REPOSITORY)
    readonly costing: ProduccionFurnitureCostingRepository,
    @Inject(APPLICATION_REPOSITORY)
    private readonly applications: ApplicationRepository,
    @Inject(PRODUCCION_CONFIG_REPOSITORY)
    readonly config: ProduccionConfigRepository,
  ) {}

  async appId(): Promise<string> {
    const app = await this.applications.findBySlug(SLUG);
    if (!app?.id)
      throw new BadRequestException('Aplicación produccion no encontrada');
    return app.id;
  }

  async settings(applicationId: string): Promise<ProduccionAppSettingsDto> {
    await this.config.ensureDefaults(applicationId);
    return this.config.getSettings(applicationId);
  }

  async getOrFail(
    id: string,
    applicationSlug: string = SLUG,
  ): Promise<ProduccionOrderRecord> {
    const row = await this.repo.findRecord(id, applicationSlug);
    if (!row) throw new NotFoundException('Pedido no encontrado');
    return row;
  }

  async getPendingOrFail(id: string, applicationSlug: string) {
    assertProduccion(applicationSlug);
    const row = await this.getOrFail(id, applicationSlug);
    if (row.status !== 'PENDING')
      throw new ConflictException(ORDER_NOT_PENDING_MESSAGE);
    return row;
  }

  async clientOrFail(
    applicationId: string,
    clientId: string,
  ): Promise<ProduccionSalesClient> {
    const client = await this.repo.findClient(applicationId, clientId);
    if (!client) throw new BadRequestException('Cliente no encontrado');
    return client;
  }

  /** `PED-<año>-<APELLIDO>-nnnn` (serie ORDER). */
  async allocateOrderCode(
    applicationId: string,
    client: ProduccionSalesClient,
  ) {
    const key = PRODUCCION_NUMBERING_SERIES_KEYS.ORDER;
    return allocateProduccionCode(
      this.config,
      applicationId,
      key,
      await seriesPrefix(this.config, applicationId, key, 'PED'),
      clientCodeParty(client),
      (c) => this.repo.orderCodeExists(applicationId, c),
    );
  }

  /** `MED-<año>-<APELLIDO>-nnnn` (serie FURNITURE) para fichas a medida. */
  async allocateCustomFurnitureCode(
    applicationId: string,
    client: ProduccionSalesClient,
  ) {
    return allocateProduccionCode(
      this.config,
      applicationId,
      PRODUCCION_NUMBERING_SERIES_KEYS.FURNITURE,
      'MED',
      clientCodeParty(client),
      (c) => this.repo.furnitureCodeExists(applicationId, c),
    );
  }

  /** Costeo vigente (base) del mueble. */
  async liveCost(furnitureId: string): Promise<CostBreakdown | null> {
    const inputs = await this.costing.getCostingInputs(furnitureId, SLUG);
    if (!inputs) return null;
    return computeFurnitureCosting(inputs, {}).breakdown;
  }

  async detail(
    record: ProduccionOrderRecord,
    settings?: ProduccionAppSettingsDto,
  ): Promise<ProduccionOrderDetail> {
    const s = settings ?? (await this.settings(record.applicationId));
    return buildOrderDetail(record, s.baseCurrency);
  }

  async detailById(id: string, applicationSlug: string = SLUG) {
    return this.detail(await this.getOrFail(id, applicationSlug));
  }
}

export function buildOrderDetail(
  record: ProduccionOrderRecord,
  baseCurrency: ProduccionOrderDetail['baseCurrency'],
): ProduccionOrderDetail {
  const { totals, balance } = orderBalance(record);
  const qty = deliveryQuantitiesByLine(record.lines, record.deliveryLines);
  const lines = [...record.lines]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((l) => {
      const q = qty.get(l.id)!;
      const lineSubtotal = salesLineSubtotal(l);
      return {
        ...l,
        deliveredQty: q.delivered,
        scheduledQty: q.scheduled,
        pendingQty: q.pending,
        lineSubtotal,
        lineTotal: lineSubtotal,
      };
    });
  return {
    id: record.id,
    code: record.code,
    legacyCode: record.legacyCode,
    status: record.status,
    isOverdue: isOrderOverdue(record.status, record.promisedDeliveryAt),
    clientId: record.clientId,
    clientName: record.clientName,
    quotationId: record.quotationId,
    quotationCode: record.quotationCode,
    quotation: record.quotationId
      ? { id: record.quotationId, code: record.quotationCode ?? '' }
      : null,
    workOrderId: record.workOrderId,
    workOrderCode: record.workOrderCode,
    workOrder: record.workOrderId
      ? {
          id: record.workOrderId,
          code: record.workOrderCode ?? '',
          status: record.workOrderStatus,
          progressPercent: record.workOrderProgressPercent,
        }
      : null,
    currency: record.currency,
    baseCurrency,
    exchangeRate: record.exchangeRate,
    discountAmount: record.discountAmount,
    igvEnabled: record.igvEnabled,
    igvPercent: record.igvPercent,
    depositPercent: record.depositPercent,
    promisedDeliveryAt: record.promisedDeliveryAt,
    orderedAt: record.orderedAt,
    notes: record.notes,
    lines,
    totals,
    totalAmount: totals.total,
    balance,
    suggestedDeposit: totals.suggestedDeposit,
    hasDeposit: balance.paid > BALANCE_EPSILON,
    fullyDelivered: isFullyDelivered(record.lines, record.deliveryLines),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

export function buildOrderListItem(
  record: ProduccionOrderRecord,
): ProduccionOrderListItem {
  const { totals, balance } = orderBalance(record);
  return {
    id: record.id,
    code: record.code,
    legacyCode: record.legacyCode,
    status: record.status,
    isOverdue: isOrderOverdue(record.status, record.promisedDeliveryAt),
    clientId: record.clientId,
    clientName: record.clientName,
    quotationId: record.quotationId,
    quotationCode: record.quotationCode,
    workOrderId: record.workOrderId,
    workOrderCode: record.workOrderCode,
    workOrderStatus: record.workOrderStatus,
    currency: record.currency,
    promisedDeliveryAt: record.promisedDeliveryAt,
    orderedAt: record.orderedAt,
    linesCount: record.lines.length,
    total: totals.total,
    totalAmount: totals.total,
    paid: balance.paid,
    pending: balance.pending,
    paidPercent: balance.paidPercent,
    updatedAt: record.updatedAt,
  };
}
