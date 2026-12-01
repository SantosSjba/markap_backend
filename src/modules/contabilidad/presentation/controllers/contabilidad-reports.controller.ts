import { RequiresApplication } from '../../../../shared/presentation/decorators/application-access.decorators';
import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../../shared/presentation/guards/jwt-auth.guard';
import { ContabilidadReportsOperationsService } from '../../application/services/contabilidad-reports-operations.service';
import type { FinancialReportParams } from '../../application/services/financial-report-query';

const SCOPE_ENUM = ['PERIOD', 'YTD', 'RANGE'];
const COMPARE_ENUM = ['PRIOR_PERIOD', 'PRIOR_YEAR', 'NONE'];

function reportParams(q: Record<string, string | undefined>) {
  return {
    periodId: q.periodId,
    legalEntityId: q.legalEntityId,
    scope: q.scope,
    compare: q.compare,
    dateFrom: q.dateFrom,
    dateTo: q.dateTo,
  } satisfies FinancialReportParams;
}

@ApiTags('Contabilidad — Reportes')
@RequiresApplication('contabilidad')
@Controller('contabilidad-reports')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth('JWT-auth')
export class ContabilidadReportsController {
  constructor(private readonly reports: ContabilidadReportsOperationsService) {}

  @Get('dashboard')
  @ApiOperation({
    summary:
      'KPIs del inicio con la selección común de reportes (periodo/acumulado/rango, comparativo y empresa)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'periodId', required: false })
  @ApiQuery({ name: 'legalEntityId', required: false })
  @ApiQuery({ name: 'scope', required: false, enum: SCOPE_ENUM })
  @ApiQuery({ name: 'compare', required: false, enum: COMPARE_ENUM })
  @ApiQuery({ name: 'dateFrom', required: false })
  @ApiQuery({ name: 'dateTo', required: false })
  getDashboard(
    @Query() query: Record<string, string | undefined>,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.reports.getDashboard(applicationSlug, {
      ...reportParams(query),
      compare: query.compare ?? 'NONE',
    });
  }

  @Get('monthly-results')
  @ApiOperation({
    summary:
      'Ingresos, gastos y resultado de cada mes del año (serie para gráficos)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'year', required: false })
  @ApiQuery({ name: 'legalEntityId', required: false })
  getMonthlyResults(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('year') year?: string,
    @Query('legalEntityId') legalEntityId?: string,
  ) {
    return this.reports.getMonthlyResults(
      applicationSlug,
      year ? Number(year) : undefined,
      legalEntityId,
    );
  }

  @Get('trial-balance')
  @ApiOperation({
    summary:
      'Balance de comprobación (saldo inicial, debe, haber y saldo); con centro de costo es analítico',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'periodId', required: false })
  @ApiQuery({ name: 'legalEntityId', required: false })
  @ApiQuery({ name: 'scope', required: false, enum: SCOPE_ENUM })
  @ApiQuery({ name: 'dateFrom', required: false })
  @ApiQuery({ name: 'dateTo', required: false })
  @ApiQuery({ name: 'costCenterId', required: false })
  getTrialBalance(
    @Query() query: Record<string, string | undefined>,
    @Query('applicationSlug') applicationSlug?: string,
    @Query('costCenterId') costCenterId?: string,
  ) {
    return this.reports.getTrialBalance(
      applicationSlug,
      { ...reportParams(query), compare: 'NONE' },
      costCenterId,
    );
  }

  @Get('financial-analysis')
  @ApiOperation({
    summary:
      'Ratios financieros (liquidez, endeudamiento, rotaciones, márgenes, ROA, ROE) con comparativo',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'periodId', required: false })
  @ApiQuery({ name: 'legalEntityId', required: false })
  @ApiQuery({ name: 'scope', required: false, enum: SCOPE_ENUM })
  @ApiQuery({ name: 'compare', required: false, enum: COMPARE_ENUM })
  @ApiQuery({ name: 'dateFrom', required: false })
  @ApiQuery({ name: 'dateTo', required: false })
  getFinancialAnalysis(
    @Query() query: Record<string, string | undefined>,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.reports.getFinancialAnalysis(
      applicationSlug,
      reportParams(query),
    );
  }

  @Get('cash-flow-treasury')
  @ApiOperation({ summary: 'Flujo de caja desde tesorería (método directo)' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'periodId', required: true })
  getCashFlowTreasury(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('periodId') periodId?: string,
  ) {
    return this.reports.getCashFlowTreasury(applicationSlug, periodId);
  }
}
