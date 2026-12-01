import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { EntityNotFoundException } from '../../../../shared/domain/exceptions/domain.exception';
import type { ApplicationRepository } from '../../../identity/domain/repositories/application.repository';
import { APPLICATION_REPOSITORY } from '../../../identity/domain/repositories/application.repository';
import type { ContabilidadReportsRepository } from '../../domain/repositories/contabilidad-reports.repository';
import { CONTABILIDAD_REPORTS_REPOSITORY } from '../../domain/repositories/contabilidad-reports.repository';
import {
  buildFinancialReportQuery,
  type FinancialReportParams,
} from './financial-report-query';

const CONTABILIDAD_SLUG = 'contabilidad';

function assertContabilidadSlug(slug: string | undefined | null) {
  if (slug?.trim() !== CONTABILIDAD_SLUG) {
    throw new BadRequestException(
      'Esta operación solo aplica a Contabilidad (applicationSlug=contabilidad).',
    );
  }
}

@Injectable()
export class ContabilidadReportsOperationsService {
  constructor(
    @Inject(CONTABILIDAD_REPORTS_REPOSITORY)
    private readonly reports: ContabilidadReportsRepository,
    @Inject(APPLICATION_REPOSITORY)
    private readonly applications: ApplicationRepository,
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

  private requirePeriodId(periodId?: string): string {
    if (!periodId?.trim())
      throw new BadRequestException('periodId es obligatorio.');
    return periodId.trim();
  }

  private mapError(e: unknown, fallback: string): never {
    const message = e instanceof Error ? e.message : fallback;
    throw new BadRequestException(message);
  }

  async getDashboard(
    applicationSlug: string | undefined,
    params: FinancialReportParams,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const query = buildFinancialReportQuery(params);
    try {
      return await this.reports.getDashboard(applicationId, query);
    } catch (e) {
      this.mapError(e, 'No se pudo cargar el dashboard.');
    }
  }

  /** Ingresos, gastos y resultado de los 12 meses del año. */
  async getMonthlyResults(
    applicationSlug: string | undefined,
    year: number | undefined,
    legalEntityId?: string,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const y = year ?? new Date().getFullYear();
    if (!Number.isInteger(y) || y < 2000 || y > 2100) {
      throw new BadRequestException('Año no válido.');
    }
    try {
      return await this.reports.monthlyResults(applicationId, {
        year: y,
        legalEntityId: legalEntityId?.trim() || null,
      });
    } catch (e) {
      this.mapError(e, 'No se pudo generar la serie mensual.');
    }
  }

  async getTrialBalance(
    applicationSlug: string | undefined,
    params: FinancialReportParams,
    costCenterId?: string,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const query = buildFinancialReportQuery(params);
    try {
      return await this.reports.getTrialBalance(
        applicationId,
        query,
        costCenterId?.trim() || null,
      );
    } catch (e) {
      this.mapError(e, 'No se pudo generar el balance de comprobación.');
    }
  }

  async getFinancialAnalysis(
    applicationSlug: string | undefined,
    params: FinancialReportParams,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const query = buildFinancialReportQuery(params);
    try {
      return await this.reports.getFinancialAnalysis(applicationId, query);
    } catch (e) {
      this.mapError(e, 'No se pudo generar el análisis financiero.');
    }
  }

  async getCashFlowTreasury(
    applicationSlug: string | undefined,
    periodId?: string,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const id = this.requirePeriodId(periodId);
    try {
      return await this.reports.getCashFlowTreasury(applicationId, id);
    } catch (e) {
      this.mapError(e, 'No se pudo generar el flujo de caja.');
    }
  }
}
