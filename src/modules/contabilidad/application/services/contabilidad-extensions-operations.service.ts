import { mapOperationError } from '../../../../shared/application/errors/map-operation-error';
import { PersistenceErrorPort } from '../../../../shared/application/ports/persistence-error.port';

import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EntityNotFoundException } from '../../../../shared/domain/exceptions/domain.exception';
import type { ApplicationRepository } from '../../../identity/domain/repositories/application.repository';
import { APPLICATION_REPOSITORY } from '../../../identity/domain/repositories/application.repository';
import type {
  ContabilidadExtensionsRepository,
  CreateElectronicDocumentLogInput,
  CreateJournalTemplateInput,
  ListElectronicDocumentLogsFilters,
  ListExchangeRatesFilters,
  UpdateJournalTemplateInput,
  UpsertExchangeRateInput,
  UpsertIncomeTaxPeriodInput,
} from '../../domain/repositories/contabilidad-extensions.repository';
import { CONTABILIDAD_EXTENSIONS_REPOSITORY } from '../../domain/repositories/contabilidad-extensions.repository';
import type { ContabilidadPeriodRepository } from '../../domain/repositories/contabilidad-period.repository';
import { CONTABILIDAD_PERIOD_REPOSITORY } from '../../domain/repositories/contabilidad-period.repository';
import {
  CONTABILIDAD_AUDIT_ACTION,
  CONTABILIDAD_AUDIT_ENTITY_TYPE,
} from '../../domain/constants/contabilidad-audit.defaults';
import { PeriodTransactionPort } from '../ports/period-transaction.port';
import { ContabilidadAuditOperationsService } from './contabilidad-audit-operations.service';

const CONTABILIDAD_SLUG = 'contabilidad';

function assertContabilidadSlug(slug: string | undefined | null) {
  if (slug?.trim() !== CONTABILIDAD_SLUG) {
    throw new BadRequestException(
      'Esta operación solo aplica a Contabilidad (applicationSlug=contabilidad).',
    );
  }
}

@Injectable()
export class ContabilidadExtensionsOperationsService {
  constructor(
    private readonly persistenceErrors: PersistenceErrorPort,

    @Inject(CONTABILIDAD_EXTENSIONS_REPOSITORY)
    private readonly extensions: ContabilidadExtensionsRepository,
    @Inject(CONTABILIDAD_PERIOD_REPOSITORY)
    private readonly periods: ContabilidadPeriodRepository,
    @Inject(APPLICATION_REPOSITORY)
    private readonly applications: ApplicationRepository,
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

  async listExchangeRates(
    applicationSlug: string | undefined,
    filters: ListExchangeRatesFilters,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const rates = await this.extensions.listExchangeRates(
      applicationId,
      filters,
    );
    return { rates };
  }

  async upsertExchangeRate(
    applicationSlug: string | undefined,
    body: UpsertExchangeRateInput,
    userId?: string | null,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    if (!body.rateDate?.trim() || !body.currencyCode?.trim()) {
      throw new BadRequestException('Fecha y moneda son obligatorias.');
    }
    try {
      return await this.transactions.run(async () => {
        const rate = await this.extensions.upsertExchangeRate(
          applicationId,
          body,
        );
        await this.audit.log({
          applicationId,
          entityType: CONTABILIDAD_AUDIT_ENTITY_TYPE.EXCHANGE_RATE,
          entityId: rate.id,
          action: CONTABILIDAD_AUDIT_ACTION.EXCHANGE_RATE_UPSERT,
          userId: userId ?? null,
          summary: `Tipo de cambio ${rate.currencyCode} ${rate.rateDate}: compra ${rate.buyRate}, venta ${rate.sellRate}`,
          payload: { ...rate },
        });
        return rate;
      });
    } catch (error) {
      mapOperationError(error, this.persistenceErrors);
    }
  }

  /**
   * Elimina un tipo de cambio (auditado). Los comprobantes y asientos ya
   * registrados guardan su propio tipo de cambio y no cambian.
   */
  async deleteExchangeRate(
    applicationSlug: string | undefined,
    id: string,
    userId?: string | null,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    try {
      return await this.transactions.run(async () => {
        const rate = await this.extensions.deleteExchangeRate(
          applicationId,
          id,
        );
        if (!rate) throw new NotFoundException('Tipo de cambio no encontrado.');
        await this.audit.log({
          applicationId,
          entityType: CONTABILIDAD_AUDIT_ENTITY_TYPE.EXCHANGE_RATE,
          entityId: rate.id,
          action: CONTABILIDAD_AUDIT_ACTION.EXCHANGE_RATE_DELETE,
          userId: userId ?? null,
          summary: `Tipo de cambio ${rate.currencyCode} ${rate.rateDate} eliminado (compra ${rate.buyRate}, venta ${rate.sellRate})`,
          payload: { ...rate },
        });
        return { deleted: true, id: rate.id };
      });
    } catch (error) {
      mapOperationError(error, this.persistenceErrors);
    }
  }

  /** Tipo de cambio aplicable a una fecha (o el último publicado antes). */
  async resolveExchangeRate(
    applicationSlug: string | undefined,
    currencyCode: string | undefined,
    date: string | undefined,
    nature?: string,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    if (!currencyCode?.trim() || !date?.trim()) {
      throw new BadRequestException('Fecha y moneda son obligatorias.');
    }
    try {
      return await this.extensions.resolveExchangeRate(
        applicationId,
        currencyCode.trim(),
        date.trim(),
        nature?.trim() || undefined,
      );
    } catch (error) {
      mapOperationError(error, this.persistenceErrors);
    }
  }

  async listJournalTemplates(applicationSlug: string | undefined) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const templates = await this.extensions.listJournalTemplates(applicationId);
    return { templates };
  }

  async getJournalTemplate(applicationSlug: string | undefined, id: string) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const template = await this.extensions.findJournalTemplateById(
      applicationId,
      id,
    );
    if (!template)
      throw new EntityNotFoundException('ContabilidadJournalTemplate', id);
    return template;
  }

  async createJournalTemplate(
    applicationSlug: string | undefined,
    body: CreateJournalTemplateInput,
    userId?: string | null,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    if (!body.name?.trim())
      throw new BadRequestException('Nombre de plantilla obligatorio.');
    if (!body.lines?.length)
      throw new BadRequestException(
        'La plantilla debe tener al menos una línea.',
      );
    try {
      return await this.transactions.run(async () => {
        const template = await this.extensions.createJournalTemplate(
          applicationId,
          body,
        );
        await this.audit.log({
          applicationId,
          entityType: CONTABILIDAD_AUDIT_ENTITY_TYPE.JOURNAL_TEMPLATE,
          entityId: template.id,
          action: CONTABILIDAD_AUDIT_ACTION.TEMPLATE_CREATE,
          userId: userId ?? null,
          summary: `Plantilla «${template.name}» creada`,
          payload: { name: template.name, lines: template.lines.length },
        });
        return template;
      });
    } catch (error) {
      mapOperationError(error, this.persistenceErrors);
    }
  }

  async updateJournalTemplate(
    applicationSlug: string | undefined,
    id: string,
    body: UpdateJournalTemplateInput,
    userId?: string | null,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const existing = await this.extensions.findJournalTemplateById(
      applicationId,
      id,
    );
    if (!existing)
      throw new EntityNotFoundException('ContabilidadJournalTemplate', id);
    try {
      return await this.transactions.run(async () => {
        const template = await this.extensions.updateJournalTemplate(
          applicationId,
          id,
          body,
        );
        await this.audit.log({
          applicationId,
          entityType: CONTABILIDAD_AUDIT_ENTITY_TYPE.JOURNAL_TEMPLATE,
          entityId: id,
          action: CONTABILIDAD_AUDIT_ACTION.TEMPLATE_UPDATE,
          userId: userId ?? null,
          summary: `Plantilla «${template.name}» actualizada`,
          payload: {
            before: { name: existing.name, lines: existing.lines.length },
            after: { name: template.name, lines: template.lines.length },
          },
        });
        return template;
      });
    } catch (error) {
      mapOperationError(error, this.persistenceErrors);
    }
  }

  async deleteJournalTemplate(
    applicationSlug: string | undefined,
    id: string,
    userId?: string | null,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const existing = await this.extensions.findJournalTemplateById(
      applicationId,
      id,
    );
    if (!existing)
      throw new EntityNotFoundException('ContabilidadJournalTemplate', id);
    try {
      await this.transactions.run(async () => {
        await this.extensions.deleteJournalTemplate(applicationId, id);
        await this.audit.log({
          applicationId,
          entityType: CONTABILIDAD_AUDIT_ENTITY_TYPE.JOURNAL_TEMPLATE,
          entityId: id,
          action: CONTABILIDAD_AUDIT_ACTION.TEMPLATE_DELETE,
          userId: userId ?? null,
          summary: `Plantilla «${existing.name}» eliminada`,
          payload: { name: existing.name },
        });
      });
      return { deleted: true };
    } catch (error) {
      mapOperationError(error, this.persistenceErrors);
    }
  }

  async applyJournalTemplate(applicationSlug: string | undefined, id: string) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    try {
      return await this.extensions.applyJournalTemplate(applicationId, id);
    } catch (error) {
      mapOperationError(error, this.persistenceErrors);
    }
  }

  async generateInventorySnapshot(
    applicationSlug: string | undefined,
    periodId: string,
  ) {
    if (!periodId?.trim())
      throw new BadRequestException('periodId es obligatorio.');
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const period = await this.periods.findPeriodById(
      applicationId,
      periodId.trim(),
    );
    if (!period)
      throw new EntityNotFoundException('ContabilidadPeriod', periodId);
    try {
      const snapshots = await this.extensions.generateInventorySnapshot(
        applicationId,
        periodId.trim(),
      );
      return { snapshots };
    } catch (error) {
      mapOperationError(error, this.persistenceErrors);
    }
  }

  async listInventorySnapshots(
    applicationSlug: string | undefined,
    periodId: string,
  ) {
    if (!periodId?.trim())
      throw new BadRequestException('periodId es obligatorio.');
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const snapshots = await this.extensions.listInventorySnapshots(
      applicationId,
      periodId.trim(),
    );
    return { snapshots };
  }

  async listElectronicDocumentLogs(
    applicationSlug: string | undefined,
    filters: ListElectronicDocumentLogsFilters,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const logs = await this.extensions.listElectronicDocumentLogs(
      applicationId,
      filters,
    );
    return { logs };
  }

  async createElectronicDocumentLog(
    applicationSlug: string | undefined,
    body: CreateElectronicDocumentLogInput,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    if (!body.documentKind?.trim() || !body.documentRef?.trim()) {
      throw new BadRequestException(
        'Tipo y referencia de documento son obligatorios.',
      );
    }
    if (body.periodId) {
      const period = await this.periods.findPeriodById(
        applicationId,
        body.periodId,
      );
      if (!period)
        throw new EntityNotFoundException('ContabilidadPeriod', body.periodId);
    }
    try {
      return await this.extensions.createElectronicDocumentLog(
        applicationId,
        body,
      );
    } catch (error) {
      mapOperationError(error, this.persistenceErrors);
    }
  }

  async getIncomeTaxSummary(
    applicationSlug: string | undefined,
    periodId: string,
  ) {
    if (!periodId?.trim())
      throw new BadRequestException('periodId es obligatorio.');
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const period = await this.periods.findPeriodById(
      applicationId,
      periodId.trim(),
    );
    if (!period)
      throw new EntityNotFoundException('ContabilidadPeriod', periodId);
    try {
      return await this.extensions.getIncomeTaxSummary(
        applicationId,
        periodId.trim(),
      );
    } catch (error) {
      mapOperationError(error, this.persistenceErrors);
    }
  }

  async getIncomeTaxDetail(
    applicationSlug: string | undefined,
    periodId: string,
  ) {
    if (!periodId?.trim())
      throw new BadRequestException('periodId es obligatorio.');
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const period = await this.periods.findPeriodById(
      applicationId,
      periodId.trim(),
    );
    if (!period)
      throw new EntityNotFoundException('ContabilidadPeriod', periodId);
    try {
      return await this.extensions.getIncomeTaxDetail(
        applicationId,
        periodId.trim(),
      );
    } catch (error) {
      mapOperationError(error, this.persistenceErrors);
    }
  }

  async upsertIncomeTaxPeriod(
    applicationSlug: string | undefined,
    periodId: string,
    body: UpsertIncomeTaxPeriodInput,
  ) {
    if (!periodId?.trim())
      throw new BadRequestException('periodId es obligatorio.');
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const period = await this.periods.findPeriodById(
      applicationId,
      periodId.trim(),
    );
    if (!period)
      throw new EntityNotFoundException('ContabilidadPeriod', periodId);
    if (period.status !== 'OPEN') {
      throw new BadRequestException('El periodo contable está cerrado.');
    }
    try {
      return await this.extensions.upsertIncomeTaxPeriodSummary(
        applicationId,
        periodId.trim(),
        body,
      );
    } catch (error) {
      mapOperationError(error, this.persistenceErrors);
    }
  }

  async exportIncomeTaxDraft(
    applicationSlug: string | undefined,
    periodId: string,
  ) {
    if (!periodId?.trim())
      throw new BadRequestException('periodId es obligatorio.');
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const period = await this.periods.findPeriodById(
      applicationId,
      periodId.trim(),
    );
    if (!period)
      throw new EntityNotFoundException('ContabilidadPeriod', periodId);
    try {
      return await this.extensions.exportIncomeTaxDraft(
        applicationId,
        periodId.trim(),
      );
    } catch (error) {
      mapOperationError(error, this.persistenceErrors);
    }
  }
}
