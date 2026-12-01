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
import {
  type CostBreakdown,
  suggestUnitPrice,
} from '../../../domain/costing/furniture-cost.calculator';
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
  PRODUCCION_QUOTATION_REPOSITORY,
  type ProduccionQuotationDetail,
  type ProduccionQuotationLineView,
  type ProduccionQuotationListItem,
  type ProduccionQuotationRecord,
  type ProduccionQuotationRepository,
  type ProduccionSalesClient,
} from '../../../domain/repositories/produccion-sales.repository';
import {
  isQuotationExpired,
  QUOTATION_NOT_DRAFT_MESSAGE,
  salesLineSubtotal,
} from '../../../domain/sales/quotation-rules';
import { clientCodeParty } from '../../../domain/utils/produccion-code.util';
import {
  allocateProduccionCode,
  assertProduccion,
  limaYear,
  parseCurrency,
  seriesPrefix,
  SLUG,
} from './produccion-sales-codes';
import { round2 } from '../../../domain/utils/round';
import { computeFurnitureCosting } from '../produccion-furniture-costing/produccion-furniture-costing.use-cases';
import { ProduccionOrdersSupport } from './produccion-orders.support';

export { assertProduccion, limaYear, parseCurrency, SLUG };
export { QUOTATION_NOT_DRAFT_MESSAGE };
export const QUOTATION_RATE_REQUIRED_MESSAGE =
  'Indica el tipo de cambio de la cotización';
export const QUOTATION_EXPIRED_MESSAGE =
  'La cotización está vencida; crea una nueva versión para actualizar precios y vigencia';

/** TC obligatorio (> 0) si la moneda ≠ base; en moneda base se guarda null. */
export function resolveRate(
  currency: string,
  baseCurrency: string,
  rate: number | null | undefined,
): number | null {
  if (currency === baseCurrency) return null;
  if (rate == null || !Number.isFinite(rate) || rate <= 0) {
    throw new BadRequestException(QUOTATION_RATE_REQUIRED_MESSAGE);
  }
  return rate;
}

/**
 * Dependencias y reglas compartidas por los casos de uso de cotizaciones: contexto de la app,
 * códigos, vista de detalle (totales, costo estimado vivo o congelado, margen) y guardas de estado.
 */
@Injectable()
export class ProduccionQuotationsSupport {
  constructor(
    @Inject(PRODUCCION_QUOTATION_REPOSITORY)
    readonly repo: ProduccionQuotationRepository,
    @Inject(PRODUCCION_FURNITURE_COSTING_REPOSITORY)
    readonly costing: ProduccionFurnitureCostingRepository,
    @Inject(APPLICATION_REPOSITORY)
    private readonly applications: ApplicationRepository,
    @Inject(PRODUCCION_CONFIG_REPOSITORY)
    readonly config: ProduccionConfigRepository,
    readonly orders: ProduccionOrdersSupport,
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
  ): Promise<ProduccionQuotationRecord> {
    const row = await this.repo.findRecord(id, applicationSlug);
    if (!row) throw new NotFoundException('Cotización no encontrada');
    return row;
  }

  async getDraftOrFail(id: string, applicationSlug: string) {
    assertProduccion(applicationSlug);
    const row = await this.getOrFail(id, applicationSlug);
    if (row.status !== 'DRAFT')
      throw new ConflictException(QUOTATION_NOT_DRAFT_MESSAGE);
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

  private prefix(applicationId: string, key: string, fallback: string) {
    return seriesPrefix(this.config, applicationId, key, fallback);
  }

  private allocate(
    applicationId: string,
    key: string,
    prefix: string,
    party: string,
    exists: (code: string) => Promise<boolean>,
  ): Promise<string> {
    return allocateProduccionCode(
      this.config,
      applicationId,
      key,
      prefix,
      party,
      exists,
    );
  }

  /** `COT-<año>-<APELLIDO|RAZÓN>-nnnn` (serie QUOTATION). */
  async allocateQuotationCode(
    applicationId: string,
    client: ProduccionSalesClient,
  ) {
    const key = PRODUCCION_NUMBERING_SERIES_KEYS.QUOTATION;
    return this.allocate(
      applicationId,
      key,
      await this.prefix(applicationId, key, 'COT'),
      clientCodeParty(client),
      (c) => this.repo.quotationCodeExists(applicationId, c),
    );
  }

  /** `MED-<año>-<APELLIDO>-nnnn` (serie FURNITURE) para fichas a medida. */
  async allocateCustomFurnitureCode(
    applicationId: string,
    client: ProduccionSalesClient,
  ) {
    return this.allocate(
      applicationId,
      PRODUCCION_NUMBERING_SERIES_KEYS.FURNITURE,
      'MED',
      clientCodeParty(client),
      (c) => this.repo.furnitureCodeExists(applicationId, c),
    );
  }

  /** `PED-<año>-<APELLIDO>-nnnn` (serie ORDER). */
  async allocateOrderCode(
    applicationId: string,
    client: ProduccionSalesClient,
  ) {
    const key = PRODUCCION_NUMBERING_SERIES_KEYS.ORDER;
    return this.allocate(
      applicationId,
      key,
      await this.prefix(applicationId, key, 'PED'),
      clientCodeParty(client),
      (c) => this.repo.orderCodeExists(applicationId, c),
    );
  }

  /** Costeo vigente (base) del mueble: materiales, MO, extras y total. */
  async liveCost(furnitureId: string): Promise<CostBreakdown | null> {
    const inputs = await this.costing.getCostingInputs(furnitureId, SLUG);
    if (!inputs) return null;
    return computeFurnitureCosting(inputs, {}).breakdown;
  }

  async detail(
    record: ProduccionQuotationRecord,
    settings?: ProduccionAppSettingsDto,
  ): Promise<ProduccionQuotationDetail> {
    const s = settings ?? (await this.settings(record.applicationId));
    const base = s.baseCurrency;
    const rate = record.currency === base ? null : record.exchangeRate;
    const missingRate = record.currency !== base && !(rate && rate > 0);
    // Costeo vigente por mueble: estimado de líneas no congeladas y precio sugerido.
    const live = new Map<string, CostBreakdown | null>();
    for (const l of record.lines) {
      if (!live.has(l.furnitureId))
        live.set(l.furnitureId, await this.liveCost(l.furnitureId));
    }

    const lines: ProduccionQuotationLineView[] = [...record.lines]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((l) => {
        const frozen = l.estimatedUnitCost != null;
        const cost = live.get(l.furnitureId) ?? null;
        const est = frozen
          ? {
              materials: l.estMaterialsUnitCost,
              labor: l.estLaborUnitCost,
              extras: l.estExtrasUnitCost,
              total: l.estimatedUnitCost,
            }
          : {
              materials: cost?.materials ?? null,
              labor: cost?.labor ?? null,
              extras: cost?.extras ?? null,
              total: cost?.total ?? null,
            };
        const utility = l.utilityPercent ?? s.defaultUtilityPercent;
        const lineSubtotal = salesLineSubtotal(l);
        return {
          id: l.id,
          kind: l.kind,
          furnitureId: l.furnitureId,
          furnitureCode: l.furnitureCode,
          furnitureName: l.furnitureName,
          furnitureIsCustom: l.furnitureIsCustom,
          description: l.description,
          dimensionsText: l.dimensionsText,
          quantity: l.quantity,
          unitPrice: l.unitPrice,
          discountPercent: l.discountPercent,
          utilityPercent: l.utilityPercent,
          notes: l.notes,
          sortOrder: l.sortOrder,
          estimatedUnitCost: est.total,
          estMaterialsUnitCost: est.materials,
          estLaborUnitCost: est.labor,
          estExtrasUnitCost: est.extras,
          isEstimateFrozen: frozen,
          estimateBackfilled: l.estimateBackfilled,
          suggestedUnitPrice:
            cost && !missingRate
              ? suggestUnitPrice(cost.total, utility, rate)
              : null,
          lineSubtotal,
          lineTotal: lineSubtotal,
        };
      });

    const totals = computeDocumentTotals({
      lines: record.lines,
      discountAmount: record.discountAmount,
      igvEnabled: record.igvEnabled,
      igvPercent: record.igvPercent,
      depositPercent: record.depositPercent,
    });
    // Margen con el subtotal sin redondear; se redondea solo al final.
    const rawSubtotal =
      record.lines.reduce(
        (acc, l) =>
          acc + l.quantity * l.unitPrice * (1 - (l.discountPercent ?? 0) / 100),
        0,
      ) - record.discountAmount;
    const costKnown = lines.every((l) => l.estimatedUnitCost != null);
    const estimatedMargin =
      missingRate || !costKnown
        ? null
        : round2(
            rawSubtotal * (rate ?? 1) -
              lines.reduce(
                (acc, l) => acc + l.quantity * (l.estimatedUnitCost ?? 0),
                0,
              ),
          );
    const isExpired = isQuotationExpired(record.status, record.validUntil);

    return {
      id: record.id,
      code: record.code,
      legacyCode: record.legacyCode,
      status: isExpired ? 'EXPIRED' : record.status,
      isExpired,
      clientId: record.clientId,
      clientName: record.clientName,
      validUntil: record.validUntil,
      sentAt: record.sentAt,
      acceptedAt: record.acceptedAt,
      rejectedAt: record.rejectedAt,
      rejectionReason: record.rejectionReason,
      notes: record.notes,
      currency: record.currency,
      baseCurrency: base,
      exchangeRate: record.exchangeRate,
      discountAmount: record.discountAmount,
      igvEnabled: record.igvEnabled,
      igvPercent: record.igvPercent,
      depositPercent: record.depositPercent,
      leadTimeDays: record.leadTimeDays,
      deliveryTerms: record.deliveryTerms,
      version: record.version,
      parentQuotationId: record.parentQuotationId,
      parentQuotationCode: record.parentQuotationCode,
      orderId: record.orderId,
      orderCode: record.orderCode,
      lines,
      totals,
      totalAmount: totals.total,
      estimatedMargin,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    };
  }

  async detailById(id: string, applicationSlug: string = SLUG) {
    return this.detail(await this.getOrFail(id, applicationSlug));
  }

  listItem(record: ProduccionQuotationRecord): ProduccionQuotationListItem {
    const totals = computeDocumentTotals({
      lines: record.lines,
      discountAmount: record.discountAmount,
      igvEnabled: record.igvEnabled,
      igvPercent: record.igvPercent,
      depositPercent: record.depositPercent,
    });
    const isExpired = isQuotationExpired(record.status, record.validUntil);
    return {
      id: record.id,
      code: record.code,
      legacyCode: record.legacyCode,
      status: isExpired ? 'EXPIRED' : record.status,
      isExpired,
      clientId: record.clientId,
      clientName: record.clientName,
      currency: record.currency,
      validUntil: record.validUntil,
      sentAt: record.sentAt,
      acceptedAt: record.acceptedAt,
      rejectionReason: record.rejectionReason,
      version: record.version,
      parentQuotationId: record.parentQuotationId,
      orderId: record.orderId,
      linesCount: record.lines.length,
      total: totals.total,
      totalAmount: totals.total,
      updatedAt: record.updatedAt,
    };
  }
}
