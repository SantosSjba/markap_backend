import { mapOperationError } from '../../../../shared/application/errors/map-operation-error';
import { PersistenceErrorPort } from '../../../../shared/application/ports/persistence-error.port';

import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { EntityNotFoundException } from '../../../../shared/domain/exceptions/domain.exception';
import type { ApplicationRepository } from '../../../identity/domain/repositories/application.repository';
import { APPLICATION_REPOSITORY } from '../../../identity/domain/repositories/application.repository';
import { CONTABILIDAD_PERIOD_STATUS } from '../../domain/constants/contabilidad-period.defaults';
import {
  CONTABILIDAD_DEFAULT_PERCEPTION_RATE,
  CONTABILIDAD_DEFAULT_RETENTION_RATES,
  CONTABILIDAD_DETRACTION_STATUS_LABELS,
  CONTABILIDAD_TAX_RECORD_STATUS_LABELS,
  taxRecordStatusFilter,
  CONTABILIDAD_PERCEPTION_TYPE_LABELS,
  CONTABILIDAD_RETENTION_TYPE,
  CONTABILIDAD_RETENTION_TYPE_LABELS,
  CONTABILIDAD_WITHHOLDING_DIRECTION,
  CONTABILIDAD_WITHHOLDING_DIRECTION_LABELS,
  CONTABILIDAD_WITHHOLDING_THRESHOLD_PEN,
} from '../../domain/constants/contabilidad-taxes.defaults';
import { CONTABILIDAD_TREASURY_SOURCE_TYPE } from '../../domain/constants/contabilidad-treasury.defaults';
import type { ContabilidadConfigRepository } from '../../domain/repositories/contabilidad-config.repository';
import { CONTABILIDAD_CONFIG_REPOSITORY } from '../../domain/repositories/contabilidad-config.repository';
import type { ContabilidadPeriodRepository } from '../../domain/repositories/contabilidad-period.repository';
import { CONTABILIDAD_PERIOD_REPOSITORY } from '../../domain/repositories/contabilidad-period.repository';
import type {
  CancelWithholdingInput,
  ContabilidadTaxesRepository,
  CreateDetraccionInput,
  CreatePerceptionInput,
  CreateRetentionInput,
  PayDetraccionInput,
} from '../../domain/repositories/contabilidad-taxes.repository';
import { CONTABILIDAD_TAXES_REPOSITORY } from '../../domain/repositories/contabilidad-taxes.repository';
import { CONTABILIDAD_IGV_RATE_MODE_LABELS } from '../../domain/constants/contabilidad-tax-parameters.defaults';
import { parsePenAmount } from '../../domain/utils/contabilidad-journal-amounts';
import { periodReferenceDate } from '../../domain/utils/contabilidad-tax-params.util';
import { ContabilidadTaxParamsService } from './contabilidad-tax-params.service';

const CONTABILIDAD_SLUG = 'contabilidad';

function assertContabilidadSlug(slug: string | undefined | null) {
  if (slug?.trim() !== CONTABILIDAD_SLUG) {
    throw new BadRequestException(
      'Esta operación solo aplica a Contabilidad (applicationSlug=contabilidad).',
    );
  }
}

function assertRuc(ruc: string) {
  const clean = ruc.trim();
  if (!/^\d{11}$/.test(clean)) {
    throw new BadRequestException('RUC debe tener 11 dígitos.');
  }
}

/**
 * Retenciones, percepciones y detracciones siempre van vinculadas a un
 * comprobante: el de la dirección practicada o el de la sufrida.
 */
function assertWithholdingLink(
  direction: string | null | undefined,
  practicedInvoiceId: string | null | undefined,
  sufferedInvoiceId: string | null | undefined,
  practicedLabel: string,
  sufferedLabel: string,
) {
  const value = direction ?? CONTABILIDAD_WITHHOLDING_DIRECTION.PRACTICED;
  if (
    value !== CONTABILIDAD_WITHHOLDING_DIRECTION.PRACTICED &&
    value !== CONTABILIDAD_WITHHOLDING_DIRECTION.SUFFERED
  )
    throw new BadRequestException('Dirección no válida.');
  const practiced = value === CONTABILIDAD_WITHHOLDING_DIRECTION.PRACTICED;
  if (practiced && !practicedInvoiceId?.trim())
    throw new BadRequestException(`Indique ${practicedLabel}.`);
  if (!practiced && !sufferedInvoiceId?.trim())
    throw new BadRequestException(`Indique ${sufferedLabel}.`);
}

/** Filtros HTTP de detracciones, retenciones y percepciones. */
export interface WithholdingListParams {
  periodId?: string;
  /** Detracción: estado exacto (vacío/ALL = todos). Retención/percepción: vacío = vigentes, ALL = todas. */
  status?: string;
  salesInvoiceId?: string;
  purchaseInvoiceId?: string;
}

@Injectable()
export class ContabilidadTaxesOperationsService {
  constructor(
    private readonly persistenceErrors: PersistenceErrorPort,

    @Inject(CONTABILIDAD_TAXES_REPOSITORY)
    private readonly taxes: ContabilidadTaxesRepository,
    @Inject(CONTABILIDAD_PERIOD_REPOSITORY)
    private readonly periods: ContabilidadPeriodRepository,
    @Inject(CONTABILIDAD_CONFIG_REPOSITORY)
    private readonly config: ContabilidadConfigRepository,
    @Inject(APPLICATION_REPOSITORY)
    private readonly applications: ApplicationRepository,
    private readonly taxParams: ContabilidadTaxParamsService,
  ) {}

  /** Parámetros tributarios vigentes a una fecha (UIT, IGV/IPM, régimen) y tablas. */
  async getTaxParameters(applicationSlug?: string, date?: string) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const iso = date?.trim() || new Date().toISOString().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
      throw new BadRequestException('Fecha no válida (AAAA-MM-DD).');
    }
    const [params, tables, settings] = await Promise.all([
      this.taxParams.taxParamsAt(applicationId, iso),
      this.taxParams.loadTables(),
      this.config.getSettings(applicationId),
    ]);
    return {
      params,
      tables,
      igvRateMode: settings.igvRateMode,
      igvRateModeLabels: CONTABILIDAD_IGV_RATE_MODE_LABELS,
    };
  }

  private async resolveApplicationId(
    applicationSlug?: string,
  ): Promise<string> {
    assertContabilidadSlug(applicationSlug ?? CONTABILIDAD_SLUG);
    const app = await this.applications.findBySlug(CONTABILIDAD_SLUG);
    if (!app)
      throw new EntityNotFoundException('Application', CONTABILIDAD_SLUG);
    return app.id;
  }

  private async assertOpenPeriod(applicationId: string, periodId: string) {
    const period = await this.periods.findPeriodById(applicationId, periodId);
    if (!period) throw new EntityNotFoundException('Period', periodId);
    if (period.status !== CONTABILIDAD_PERIOD_STATUS.OPEN) {
      throw new BadRequestException('El periodo contable no está abierto.');
    }
    return period;
  }

  async getDashboard(applicationSlug?: string, periodId?: string) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    await this.taxes.ensureDefaults(applicationId);
    const settings = await this.config.getSettings(applicationId);
    if (!periodId) {
      const params = await this.taxParams.taxParamsAt(
        applicationId,
        new Date().toISOString().slice(0, 10),
      );
      return {
        igvPercent: params.igv.totalPercent,
        igvOnlyPercent: params.igv.igvPercent,
        ipmPercent: params.igv.ipmPercent,
        isDetractionAgent: settings.isDetractionAgent,
        isRetentionAgent: settings.isRetentionAgent,
        isPerceptionAgent: settings.isPerceptionAgent,
        summary: null,
      };
    }
    const period = await this.periods.findPeriodById(applicationId, periodId);
    if (!period) throw new EntityNotFoundException('Period', periodId);
    const summary = await this.taxes.getIgvSummary(
      applicationId,
      periodId,
      settings.igvPercent,
    );
    const params = await this.taxParams.taxParamsAt(
      applicationId,
      periodReferenceDate(period.year, period.month),
    );
    return {
      igvPercent: params.igv.totalPercent,
      igvOnlyPercent: params.igv.igvPercent,
      ipmPercent: params.igv.ipmPercent,
      isDetractionAgent: settings.isDetractionAgent,
      isRetentionAgent: settings.isRetentionAgent,
      isPerceptionAgent: settings.isPerceptionAgent,
      summary,
      statusLabels: CONTABILIDAD_DETRACTION_STATUS_LABELS,
      retentionTypeLabels: CONTABILIDAD_RETENTION_TYPE_LABELS,
      perceptionTypeLabels: CONTABILIDAD_PERCEPTION_TYPE_LABELS,
    };
  }

  async getIgvSummary(applicationSlug?: string, periodId?: string) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    if (!periodId) throw new BadRequestException('periodId requerido');
    const period = await this.periods.findPeriodById(applicationId, periodId);
    if (!period) throw new EntityNotFoundException('Period', periodId);
    const settings = await this.config.getSettings(applicationId);
    const summary = await this.taxes.getIgvSummary(
      applicationId,
      periodId,
      settings.igvPercent,
    );
    return { summary, igvPercent: summary.igvPercent };
  }

  async exportPdt621(applicationSlug?: string, periodId?: string) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    if (!periodId) throw new BadRequestException('periodId requerido');
    const period = await this.periods.findPeriodById(applicationId, periodId);
    if (!period) throw new EntityNotFoundException('Period', periodId);
    const [settings, profile] = await Promise.all([
      this.config.getSettings(applicationId),
      this.config.getCompanyProfile(applicationId),
    ]);
    try {
      return await this.taxes.getPdt621Export(
        applicationId,
        periodId,
        { ruc: profile.ruc, legalName: profile.legalName },
        settings.igvPercent,
      );
    } catch (e) {
      return mapOperationError(e, this.persistenceErrors);
    }
  }

  async listDetraccionRates(applicationSlug?: string, date?: string) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const onDate = date?.trim() || undefined;
    if (onDate && !/^\d{4}-\d{2}-\d{2}$/.test(onDate)) {
      throw new BadRequestException('Fecha no válida (AAAA-MM-DD).');
    }
    const rates = await this.taxes.listDetraccionRates(applicationId, onDate);
    return { rates, thresholdPen: CONTABILIDAD_WITHHOLDING_THRESHOLD_PEN };
  }

  async listDetracciones(
    applicationSlug?: string,
    filters: WithholdingListParams = {},
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const status = filters.status?.trim().toUpperCase();
    const detracciones = await this.taxes.listDetracciones(applicationId, {
      periodId: filters.periodId || undefined,
      status: status && status !== 'ALL' ? status : undefined,
      salesInvoiceId: filters.salesInvoiceId || undefined,
      purchaseInvoiceId: filters.purchaseInvoiceId || undefined,
    });
    return {
      detracciones,
      statusLabels: CONTABILIDAD_DETRACTION_STATUS_LABELS,
    };
  }

  async createDetraccion(
    applicationSlug: string | undefined,
    body: CreateDetraccionInput,
    userId?: string,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    await this.assertOpenPeriod(applicationId, body.periodId);
    assertWithholdingLink(
      body.direction,
      body.purchaseInvoiceId,
      body.salesInvoiceId,
      'la factura de compra',
      'el comprobante de venta',
    );
    if (!body.certificateNumber?.trim())
      throw new BadRequestException('Constancia requerida');
    try {
      return await this.taxes.createDetraccion(applicationId, body, userId);
    } catch (e) {
      return mapOperationError(e, this.persistenceErrors);
    }
  }

  async payDetraccion(
    applicationSlug: string | undefined,
    id: string,
    body: PayDetraccionInput,
    userId?: string,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    if (!body.description?.trim())
      throw new BadRequestException('Glosa requerida');
    if (
      body.sourceType === CONTABILIDAD_TREASURY_SOURCE_TYPE.CASH &&
      !body.cashBoxId
    ) {
      throw new BadRequestException('Seleccione caja.');
    }
    if (
      body.sourceType === CONTABILIDAD_TREASURY_SOURCE_TYPE.BANK &&
      !body.bankAccountId
    ) {
      throw new BadRequestException('Seleccione cuenta bancaria.');
    }
    try {
      return await this.taxes.payDetraccion(applicationId, id, body, userId);
    } catch (e) {
      return mapOperationError(e, this.persistenceErrors);
    }
  }

  async listRetentions(
    applicationSlug?: string,
    filters: WithholdingListParams & { retentionType?: string } = {},
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const retentions = await this.taxes.listRetentions(applicationId, {
      periodId: filters.periodId || undefined,
      retentionType: filters.retentionType || undefined,
      status: taxRecordStatusFilter(filters.status),
      salesInvoiceId: filters.salesInvoiceId || undefined,
      purchaseInvoiceId: filters.purchaseInvoiceId || undefined,
    });
    return {
      retentions,
      statusLabels: CONTABILIDAD_TAX_RECORD_STATUS_LABELS,
      retentionTypeLabels: CONTABILIDAD_RETENTION_TYPE_LABELS,
      directionLabels: CONTABILIDAD_WITHHOLDING_DIRECTION_LABELS,
      defaultRates: CONTABILIDAD_DEFAULT_RETENTION_RATES,
    };
  }

  async createRetention(
    applicationSlug: string | undefined,
    body: CreateRetentionInput,
    userId?: string,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    await this.assertOpenPeriod(applicationId, body.periodId);
    if (body.counterpartyRuc) assertRuc(body.counterpartyRuc);
    assertWithholdingLink(
      body.direction,
      body.purchaseInvoiceId,
      body.salesInvoiceId,
      'la factura de compra',
      'el comprobante de venta',
    );
    if (
      !Object.values(CONTABILIDAD_RETENTION_TYPE).includes(
        body.retentionType as 'IGV' | 'RENTA',
      )
    ) {
      throw new BadRequestException('Tipo de retención inválido');
    }
    const rate =
      body.ratePercent !== undefined
        ? Number(body.ratePercent)
        : body.retentionType === CONTABILIDAD_RETENTION_TYPE.IGV
          ? CONTABILIDAD_DEFAULT_RETENTION_RATES.IGV
          : CONTABILIDAD_DEFAULT_RETENTION_RATES.RENTA;
    try {
      return await this.taxes.createRetention(
        applicationId,
        { ...body, ratePercent: rate },
        userId,
      );
    } catch (e) {
      return mapOperationError(e, this.persistenceErrors);
    }
  }

  async listPerceptions(
    applicationSlug?: string,
    filters: WithholdingListParams = {},
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const perceptions = await this.taxes.listPerceptions(applicationId, {
      periodId: filters.periodId || undefined,
      status: taxRecordStatusFilter(filters.status),
      salesInvoiceId: filters.salesInvoiceId || undefined,
      purchaseInvoiceId: filters.purchaseInvoiceId || undefined,
    });
    return {
      perceptions,
      statusLabels: CONTABILIDAD_TAX_RECORD_STATUS_LABELS,
      perceptionTypeLabels: CONTABILIDAD_PERCEPTION_TYPE_LABELS,
      directionLabels: CONTABILIDAD_WITHHOLDING_DIRECTION_LABELS,
      defaultRate: CONTABILIDAD_DEFAULT_PERCEPTION_RATE,
    };
  }

  async createPerception(
    applicationSlug: string | undefined,
    body: CreatePerceptionInput,
    userId?: string,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    await this.assertOpenPeriod(applicationId, body.periodId);
    if (body.customerRuc) assertRuc(body.customerRuc);
    // Practicada: comprobante de venta. Sufrida: factura de compra.
    assertWithholdingLink(
      body.direction,
      body.salesInvoiceId,
      body.purchaseInvoiceId,
      'el comprobante de venta',
      'la factura de compra',
    );
    const rate =
      body.ratePercent !== undefined
        ? Number(body.ratePercent)
        : CONTABILIDAD_DEFAULT_PERCEPTION_RATE;
    if (parsePenAmount(body.taxableBase) <= 0)
      throw new BadRequestException('Base imponible inválida');
    try {
      return await this.taxes.createPerception(
        applicationId,
        { ...body, ratePercent: rate },
        userId,
      );
    } catch (e) {
      return mapOperationError(e, this.persistenceErrors);
    }
  }

  async cancelDetraccion(
    applicationSlug: string | undefined,
    id: string,
    body: CancelWithholdingInput,
    userId?: string | null,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    try {
      return await this.taxes.cancelDetraccion(applicationId, id, body, userId);
    } catch (e) {
      return mapOperationError(e, this.persistenceErrors);
    }
  }

  async cancelRetention(
    applicationSlug: string | undefined,
    id: string,
    body: CancelWithholdingInput,
    userId?: string | null,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    try {
      return await this.taxes.cancelRetention(applicationId, id, body, userId);
    } catch (e) {
      return mapOperationError(e, this.persistenceErrors);
    }
  }

  async cancelPerception(
    applicationSlug: string | undefined,
    id: string,
    body: CancelWithholdingInput,
    userId?: string | null,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    try {
      return await this.taxes.cancelPerception(applicationId, id, body, userId);
    } catch (e) {
      return mapOperationError(e, this.persistenceErrors);
    }
  }
}
