import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { EntityNotFoundException } from '../../../../shared/domain/exceptions/domain.exception';
import {
  isValidPeruvianRuc,
  normalizeRuc,
} from '../../../../shared/utils/ruc-validator';
import type { ApplicationRepository } from '../../../identity/domain/repositories/application.repository';
import { APPLICATION_REPOSITORY } from '../../../identity/domain/repositories/application.repository';
import {
  CONTABILIDAD_AUDIT_ACTION,
  CONTABILIDAD_AUDIT_ENTITY_TYPE,
} from '../../domain/constants/contabilidad-audit.defaults';
import {
  CONTABILIDAD_DOCUMENT_SERIES_KEYS,
  CONTABILIDAD_DOCUMENT_SERIES_LABELS,
  CONTABILIDAD_TAX_REGIMES,
} from '../../domain/constants/contabilidad-config.defaults';
import { CONTABILIDAD_IGV_RATE_MODE } from '../../domain/constants/contabilidad-tax-parameters.defaults';
import { CONTABILIDAD_MONTH_LABELS } from '../../domain/constants/contabilidad-period.defaults';
import type { ContabilidadAccountRepository } from '../../domain/repositories/contabilidad-account.repository';
import { CONTABILIDAD_ACCOUNT_REPOSITORY } from '../../domain/repositories/contabilidad-account.repository';
import type {
  ContabilidadCompanyProfileDto,
  ContabilidadConfigRepository,
} from '../../domain/repositories/contabilidad-config.repository';
import { CONTABILIDAD_CONFIG_REPOSITORY } from '../../domain/repositories/contabilidad-config.repository';
import type { ContabilidadLegalEntityRepository } from '../../domain/repositories/contabilidad-legal-entity.repository';
import { CONTABILIDAD_LEGAL_ENTITY_REPOSITORY } from '../../domain/repositories/contabilidad-legal-entity.repository';
import type { ContabilidadPeriodRepository } from '../../domain/repositories/contabilidad-period.repository';
import { CONTABILIDAD_PERIOD_REPOSITORY } from '../../domain/repositories/contabilidad-period.repository';
import type { ContabilidadTaxesRepository } from '../../domain/repositories/contabilidad-taxes.repository';
import { CONTABILIDAD_TAXES_REPOSITORY } from '../../domain/repositories/contabilidad-taxes.repository';
import type { ContabilidadTreasuryRepository } from '../../domain/repositories/contabilidad-treasury.repository';
import { CONTABILIDAD_TREASURY_REPOSITORY } from '../../domain/repositories/contabilidad-treasury.repository';
import { seriesKeyFormatViolation } from '../../domain/utils/contabilidad-document-series.util';
import { PeriodTransactionPort } from '../ports/period-transaction.port';
import { ContabilidadAuditOperationsService } from './contabilidad-audit-operations.service';
import { ContabilidadContextService } from './contabilidad-context.service';

const CONTABILIDAD_SLUG = 'contabilidad';

function assertContabilidadSlug(slug: string | undefined | null) {
  if (slug?.trim() !== CONTABILIDAD_SLUG) {
    throw new BadRequestException(
      'Esta configuración solo aplica a Contabilidad (applicationSlug=contabilidad).',
    );
  }
}

@Injectable()
export class ContabilidadConfigOperationsService {
  constructor(
    @Inject(CONTABILIDAD_CONFIG_REPOSITORY)
    private readonly config: ContabilidadConfigRepository,
    @Inject(APPLICATION_REPOSITORY)
    private readonly applications: ApplicationRepository,
    @Inject(CONTABILIDAD_LEGAL_ENTITY_REPOSITORY)
    private readonly legalEntities: ContabilidadLegalEntityRepository,
    @Inject(CONTABILIDAD_PERIOD_REPOSITORY)
    private readonly periods: ContabilidadPeriodRepository,
    @Inject(CONTABILIDAD_ACCOUNT_REPOSITORY)
    private readonly accounts: ContabilidadAccountRepository,
    @Inject(CONTABILIDAD_TREASURY_REPOSITORY)
    private readonly treasury: ContabilidadTreasuryRepository,
    @Inject(CONTABILIDAD_TAXES_REPOSITORY)
    private readonly taxes: ContabilidadTaxesRepository,
    private readonly context: ContabilidadContextService,
    private readonly audit: ContabilidadAuditOperationsService,
    private readonly transactions: PeriodTransactionPort,
  ) {}

  private async resolveApplicationId(
    applicationSlug?: string,
  ): Promise<string> {
    assertContabilidadSlug(applicationSlug ?? CONTABILIDAD_SLUG);
    const app = await this.applications.findBySlug(CONTABILIDAD_SLUG);
    if (!app)
      throw new EntityNotFoundException('Application', CONTABILIDAD_SLUG);
    return app.id;
  }

  /**
   * Lectura del contexto contable. No crea nada: si falta la configuración
   * inicial (empresa, catálogos o periodos) responde `setupRequired = true` y
   * el cliente llama a `POST contabilidad-config/setup`.
   */
  async bootstrap(
    applicationSlug?: string,
    legalEntityId?: string,
    year?: number,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const targetYear = this.validateYear(year);

    const [hasConfig, entities] = await Promise.all([
      this.config.hasDefaults(applicationId),
      this.legalEntities.list(applicationId),
    ]);
    // Si la empresa pedida ya no está activa se usa la principal (el cliente la recuerda).
    const requested = legalEntityId?.trim()
      ? entities.find((e) => e.id === legalEntityId.trim())
      : undefined;
    const entity =
      requested ?? entities.find((e) => e.isDefault) ?? entities[0] ?? null;

    if (!hasConfig || !entity) {
      return {
        setupRequired: true,
        company: null,
        settings: null,
        documentSeries: [],
        legalEntities: entities,
        defaultLegalEntityId: entity?.id ?? null,
        year: targetYear,
        periods: [],
        monthLabels: CONTABILIDAD_MONTH_LABELS,
      };
    }

    const [company, settings, documentSeries, periodRows, periodCount] =
      await Promise.all([
        this.config.getCompanyProfile(applicationId),
        this.config.getSettings(applicationId),
        this.config.listDocumentSeries(applicationId),
        this.periods.listPeriods(applicationId, entity.id, targetYear),
        this.periods.countPeriods(applicationId, entity.id),
      ]);

    return {
      setupRequired: periodCount === 0,
      company,
      settings,
      documentSeries,
      legalEntities: entities,
      defaultLegalEntityId: entity.id,
      year: targetYear,
      periods: periodRows,
      monthLabels: CONTABILIDAD_MONTH_LABELS,
    };
  }

  /**
   * Configuración inicial explícita (idempotente): empresa, series, entidades,
   * PCGE, centros de costo, tesorería, tributos y los periodos del año
   * anterior, actual y siguiente de la entidad. Devuelve el mismo contexto que
   * el bootstrap.
   */
  async setup(
    applicationSlug: string | undefined,
    legalEntityId?: string,
    year?: number,
    userId?: string | null,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const targetYear = this.validateYear(year);

    await this.config.ensureDefaults(applicationId);
    await this.legalEntities.ensureDefaults(applicationId);
    await this.accounts.ensurePcgeSeed(applicationId);
    await this.periods.ensureDefaultCostCenters(applicationId);
    await this.treasury.ensureDefaults(applicationId);
    await this.taxes.ensureDefaults(applicationId);

    const entityId = await this.context.resolveLegalEntityId(
      applicationId,
      legalEntityId,
    );

    await this.transactions.run(async () => {
      let created = 0;
      for (const y of [targetYear - 1, targetYear, targetYear + 1]) {
        const before = await this.periods.listPeriods(
          applicationId,
          entityId,
          y,
        );
        const rows = await this.periods.ensureYearPeriods(
          applicationId,
          entityId,
          y,
        );
        created += rows.length - before.length;
      }
      if (created > 0) {
        await this.audit.log({
          applicationId,
          legalEntityId: entityId,
          entityType: CONTABILIDAD_AUDIT_ENTITY_TYPE.PERIOD,
          entityId: null,
          action: CONTABILIDAD_AUDIT_ACTION.INITIAL_SETUP,
          userId: userId ?? null,
          summary: `Configuración inicial: periodos ${targetYear - 1}–${targetYear + 1} (${created})`,
          payload: { year: targetYear, created },
        });
      }
    });

    return this.bootstrap(applicationSlug, entityId, targetYear);
  }

  /** Series SUNAT configuradas (sin modificar nada). */
  async listDocumentSeries(applicationSlug: string | undefined) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const series = await this.config.listDocumentSeries(applicationId);
    return {
      series: series.map((s) => ({
        ...s,
        label: CONTABILIDAD_DOCUMENT_SERIES_LABELS[s.seriesKey] ?? s.seriesKey,
      })),
    };
  }

  private validateYear(year?: number): number {
    const targetYear = year ?? new Date().getFullYear();
    if (
      !Number.isInteger(targetYear) ||
      targetYear < 2000 ||
      targetYear > 2100
    ) {
      throw new BadRequestException('Año no válido.');
    }
    return targetYear;
  }

  async updateCompanyProfile(
    applicationSlug: string | undefined,
    body: Partial<ContabilidadCompanyProfileDto>,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);

    if (body.ruc !== undefined) {
      const ruc = normalizeRuc(body.ruc);
      if (ruc && !isValidPeruvianRuc(ruc)) {
        throw new BadRequestException(
          'RUC inválido. Verifique el número y el dígito verificador.',
        );
      }
      body = { ...body, ruc };
    }

    if (body.legalName !== undefined && !body.legalName.trim()) {
      throw new BadRequestException('La razón social es obligatoria.');
    }

    if (
      body.ubigeoCode !== undefined &&
      body.ubigeoCode &&
      !/^\d{6}$/.test(body.ubigeoCode)
    ) {
      throw new BadRequestException('El ubigeo debe tener 6 dígitos.');
    }

    return this.config.updateCompanyProfile(applicationId, body);
  }

  async updateSettings(
    applicationSlug: string | undefined,
    body: {
      taxRegime?: string;
      isDetractionAgent?: boolean;
      isRetentionAgent?: boolean;
      isPerceptionAgent?: boolean;
      igvPercent?: number;
      igvRateMode?: string;
      sireObligated?: boolean;
      previousYearIncome?: number | null;
      incomeTaxCoefficient?: number | null;
      currencyCode?: string;
      fiscalYearStartMonth?: number;
      amountDecimals?: number;
    },
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);

    const optionalNumber = (value: unknown): number | null | undefined => {
      if (value === undefined) return undefined;
      if (value === null || value === '') return null;
      const n =
        typeof value === 'number'
          ? value
          : typeof value === 'string'
            ? Number(value.replace(',', '.'))
            : NaN;
      if (!Number.isFinite(n)) {
        throw new BadRequestException('Ingrese un número válido.');
      }
      return n;
    };
    body = {
      ...body,
      previousYearIncome: optionalNumber(body.previousYearIncome),
      incomeTaxCoefficient: optionalNumber(body.incomeTaxCoefficient),
      ...(body.igvRateMode !== undefined
        ? { igvRateMode: String(body.igvRateMode).trim().toUpperCase() }
        : {}),
    };

    if (body.taxRegime !== undefined) {
      const valid = CONTABILIDAD_TAX_REGIMES.some(
        (r) => r.code === body.taxRegime,
      );
      if (!valid)
        throw new BadRequestException('Régimen tributario no válido.');
    }
    if (
      body.igvPercent !== undefined &&
      (body.igvPercent < 0 || body.igvPercent > 100)
    ) {
      throw new BadRequestException('IGV debe estar entre 0 y 100.');
    }
    if (
      body.igvRateMode !== undefined &&
      !Object.values(CONTABILIDAD_IGV_RATE_MODE).includes(
        body.igvRateMode as (typeof CONTABILIDAD_IGV_RATE_MODE)[keyof typeof CONTABILIDAD_IGV_RATE_MODE],
      )
    ) {
      throw new BadRequestException(
        'Modo de tasa IGV no válido (tasa legal, reducida MYPE o personalizada).',
      );
    }
    if (
      body.previousYearIncome !== undefined &&
      body.previousYearIncome !== null &&
      body.previousYearIncome < 0
    ) {
      throw new BadRequestException(
        'Los ingresos del ejercicio anterior no pueden ser negativos.',
      );
    }
    if (
      body.incomeTaxCoefficient !== undefined &&
      body.incomeTaxCoefficient !== null &&
      (body.incomeTaxCoefficient < 0 || body.incomeTaxCoefficient >= 1)
    ) {
      throw new BadRequestException(
        'El coeficiente de pagos a cuenta debe ser un valor entre 0 y 1 (p. ej. 0.0185).',
      );
    }
    if (
      body.fiscalYearStartMonth !== undefined &&
      (body.fiscalYearStartMonth < 1 || body.fiscalYearStartMonth > 12)
    ) {
      throw new BadRequestException(
        'Mes de inicio fiscal debe estar entre 1 y 12.',
      );
    }
    if (
      body.amountDecimals !== undefined &&
      (body.amountDecimals < 0 || body.amountDecimals > 4)
    ) {
      throw new BadRequestException('Decimales debe estar entre 0 y 4.');
    }
    if (
      body.currencyCode !== undefined &&
      body.currencyCode.trim().length !== 3
    ) {
      throw new BadRequestException(
        'Código de moneda debe tener 3 caracteres (ISO).',
      );
    }

    return this.config.updateSettings(applicationId, body);
  }

  async patchDocumentSeries(
    applicationSlug: string | undefined,
    seriesKey: string,
    body: {
      sunatSeries?: string;
      lastNumber?: number;
      padLength?: number;
      isActive?: boolean;
    },
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    await this.config.ensureDefaults(applicationId);

    const validKeys = Object.values(CONTABILIDAD_DOCUMENT_SERIES_KEYS);
    if (!validKeys.includes(seriesKey as (typeof validKeys)[number])) {
      throw new BadRequestException(`Serie desconocida: ${seriesKey}`);
    }
    if (body.sunatSeries !== undefined && !body.sunatSeries.trim()) {
      throw new BadRequestException('La serie SUNAT no puede estar vacía.');
    }
    if (body.sunatSeries !== undefined && body.sunatSeries.length > 4) {
      throw new BadRequestException(
        'La serie SUNAT admite hasta 4 caracteres.',
      );
    }
    if (body.sunatSeries !== undefined) {
      const formatError = seriesKeyFormatViolation(
        seriesKey,
        body.sunatSeries.trim().toUpperCase(),
      );
      if (formatError) throw new BadRequestException(formatError);
      body = { ...body, sunatSeries: body.sunatSeries.trim().toUpperCase() };
    }
    if (body.lastNumber !== undefined && body.lastNumber < 0) {
      throw new BadRequestException('El correlativo no puede ser negativo.');
    }
    if (
      body.padLength !== undefined &&
      (body.padLength < 1 || body.padLength > 8)
    ) {
      throw new BadRequestException(
        'Longitud del correlativo debe estar entre 1 y 8.',
      );
    }
    if (
      body.sunatSeries === undefined &&
      body.lastNumber === undefined &&
      body.padLength === undefined &&
      body.isActive === undefined
    ) {
      throw new BadRequestException('Envíe al menos un campo a actualizar.');
    }

    return this.config.updateDocumentSeries(applicationId, seriesKey, body);
  }

  async previewDocumentNumber(
    applicationSlug: string | undefined,
    seriesKey: string,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    return {
      number: await this.config.previewNextDocumentNumber(
        applicationId,
        seriesKey,
      ),
    };
  }
}
