import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { EntityNotFoundException } from '../../../../shared/domain/exceptions/domain.exception';
import type { ApplicationRepository } from '../../../identity/domain/repositories/application.repository';
import { APPLICATION_REPOSITORY } from '../../../identity/domain/repositories/application.repository';
import {
  CONTABILIDAD_CASH_FLOW_METHOD_LABELS,
  CONTABILIDAD_INCOME_STATEMENT_FORMAT_LABELS,
} from '../../domain/constants/contabilidad-financial-statements.defaults';
import type {
  ContabilidadFinancialRepository,
  FinancialReportSelectionDto,
} from '../../domain/repositories/contabilidad-financial.repository';
import { CONTABILIDAD_FINANCIAL_REPOSITORY } from '../../domain/repositories/contabilidad-financial.repository';
import type { ContabilidadReportsRepository } from '../../domain/repositories/contabilidad-reports.repository';
import { CONTABILIDAD_REPORTS_REPOSITORY } from '../../domain/repositories/contabilidad-reports.repository';
import {
  FinancialExportPort,
  type FinancialExportData,
  type FinancialExportHeader,
  type FinancialExportType,
} from '../ports/financial-export.port';
import { financialExportFileName } from './financial-export-filename';
import {
  buildFinancialReportQuery,
  type FinancialReportParams,
  parseCashFlowMethod,
  parseIncomeStatementFormat,
} from './financial-report-query';

const CONTABILIDAD_SLUG = 'contabilidad';
const VALID_EXPORT_TYPES: FinancialExportType[] = [
  'balance-sheet',
  'income-statement',
  'trial-balance',
  'cash-flow',
  'financial-analysis',
];

function assertContabilidadSlug(slug: string | undefined | null) {
  if (slug?.trim() !== CONTABILIDAD_SLUG) {
    throw new BadRequestException(
      'Esta operación solo aplica a Contabilidad (applicationSlug=contabilidad).',
    );
  }
}

export interface FinancialExportParams extends FinancialReportParams {
  type?: string;
  costCenterId?: string;
  /** EERR: NATURALEZA o FUNCION. */
  format?: string;
  /** Flujo de efectivo: INDIRECT o DIRECT. */
  method?: string;
}

@Injectable()
export class ContabilidadFinancialStatementsOperationsService {
  constructor(
    private readonly exporter: FinancialExportPort,
    @Inject(CONTABILIDAD_FINANCIAL_REPOSITORY)
    private readonly financial: ContabilidadFinancialRepository,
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

  private async run<T>(fn: () => Promise<T>, fallback: string): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof BadRequestException) throw e;
      throw new BadRequestException(e instanceof Error ? e.message : fallback);
    }
  }

  private parseExportType(type?: string): FinancialExportType {
    const exportType = type?.trim() as FinancialExportType;
    if (!exportType || !VALID_EXPORT_TYPES.includes(exportType)) {
      throw new BadRequestException(
        'type debe ser balance-sheet, income-statement, trial-balance, cash-flow o financial-analysis.',
      );
    }
    return exportType;
  }

  async getBalanceSheet(
    applicationSlug: string | undefined,
    params: FinancialReportParams,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const query = buildFinancialReportQuery(params);
    return this.run(
      () => this.financial.balanceSheet(applicationId, query),
      'No se pudo generar el estado de situación financiera.',
    );
  }

  async getIncomeStatement(
    applicationSlug: string | undefined,
    params: FinancialReportParams,
    format?: string,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const query = buildFinancialReportQuery(params);
    const parsed = parseIncomeStatementFormat(format);
    return this.run(
      () => this.financial.incomeStatement(applicationId, query, parsed),
      'No se pudo generar el estado de resultados.',
    );
  }

  async getCashFlowStatement(
    applicationSlug: string | undefined,
    params: FinancialReportParams,
    method?: string,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const query = buildFinancialReportQuery(params);
    const parsed = parseCashFlowMethod(method);
    return this.run(
      () => this.financial.cashFlow(applicationId, query, parsed),
      'No se pudo generar el flujo de efectivo.',
    );
  }

  private async loadExportData(
    applicationId: string,
    exportType: FinancialExportType,
    params: FinancialExportParams,
  ): Promise<{
    data: FinancialExportData;
    selection: FinancialReportSelectionDto;
    subtitle: string | null;
    suffix: string | null;
  }> {
    const query = buildFinancialReportQuery(params);
    if (exportType === 'balance-sheet') {
      const data = await this.financial.balanceSheet(applicationId, query);
      return {
        data,
        selection: data.selection,
        subtitle: `Al ${data.asOf.split('-').reverse().join('/')}`,
        suffix: null,
      };
    }
    if (exportType === 'income-statement') {
      const format = parseIncomeStatementFormat(params.format);
      const data = await this.financial.incomeStatement(
        applicationId,
        query,
        format,
      );
      return {
        data,
        selection: data.selection,
        subtitle: CONTABILIDAD_INCOME_STATEMENT_FORMAT_LABELS[format],
        suffix: format === 'FUNCION' ? 'por-funcion' : 'por-naturaleza',
      };
    }
    if (exportType === 'cash-flow') {
      const method = parseCashFlowMethod(params.method);
      const data = await this.financial.cashFlow(applicationId, query, method);
      return {
        data,
        selection: data.selection,
        subtitle: CONTABILIDAD_CASH_FLOW_METHOD_LABELS[method],
        suffix: method === 'DIRECT' ? 'metodo-directo' : 'metodo-indirecto',
      };
    }
    if (exportType === 'financial-analysis') {
      const data = await this.financial.financialAnalysis(applicationId, query);
      return { data, selection: data.selection, subtitle: null, suffix: null };
    }
    const data = await this.reports.getTrialBalance(
      applicationId,
      query,
      params.costCenterId?.trim() || null,
    );
    return {
      data,
      selection: data.selection,
      subtitle: data.isAnalytical
        ? `Analítico por centro de costo: ${data.costCenterLabel}`
        : null,
      suffix: data.isAnalytical ? 'centro-costo' : null,
    };
  }

  private header(
    selection: FinancialReportSelectionDto,
    subtitle: string | null,
  ): FinancialExportHeader {
    return {
      ruc: selection.ruc,
      legalName: selection.legalName,
      periodLabel: selection.current.label,
      priorLabel: selection.prior?.label ?? null,
      subtitle,
    };
  }

  private async export(
    applicationSlug: string | undefined,
    params: FinancialExportParams,
    ext: 'xlsx' | 'pdf',
  ): Promise<{ buffer: Buffer; fileName: string }> {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const exportType = this.parseExportType(params.type);
    return this.run(async () => {
      const { data, selection, subtitle, suffix } = await this.loadExportData(
        applicationId,
        exportType,
        params,
      );
      const header = this.header(selection, subtitle);
      const buffer =
        ext === 'xlsx'
          ? await this.exporter.excel(exportType, data, header)
          : await this.exporter.pdf(exportType, data, header);
      return {
        buffer,
        fileName: financialExportFileName(
          exportType,
          {
            ruc: selection.ruc,
            scope: selection.scope,
            dateFrom: selection.current.dateFrom,
            dateTo: selection.current.dateTo,
            suffix,
          },
          ext,
        ),
      };
    }, 'No se pudo exportar el reporte.');
  }

  exportExcel(
    applicationSlug: string | undefined,
    params: FinancialExportParams,
  ) {
    return this.export(applicationSlug, params, 'xlsx');
  }

  exportPdf(
    applicationSlug: string | undefined,
    params: FinancialExportParams,
  ) {
    return this.export(applicationSlug, params, 'pdf');
  }
}
