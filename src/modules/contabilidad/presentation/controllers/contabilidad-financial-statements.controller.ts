import { RequiresApplication } from '../../../../shared/presentation/decorators/application-access.decorators';
import { Controller, Get, Query, Res, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { JwtAuthGuard } from '../../../../shared/presentation/guards/jwt-auth.guard';
import { ContabilidadFinancialStatementsOperationsService } from '../../application/services/contabilidad-financial-statements-operations.service';
import type { FinancialReportParams } from '../../application/services/financial-report-query';

const SCOPE_ENUM = ['PERIOD', 'YTD', 'RANGE'];
const COMPARE_ENUM = ['PRIOR_PERIOD', 'PRIOR_YEAR', 'NONE'];
const EXPORT_TYPES = [
  'balance-sheet',
  'income-statement',
  'trial-balance',
  'cash-flow',
  'financial-analysis',
];

/** Query común: periodo/rango, acumulado, comparativo y empresa (RUC). */
function reportParams(q: Record<string, string | undefined>) {
  return {
    periodId: q.periodId,
    legalEntityId: q.legalEntityId,
    scope: q.scope,
    compare: q.compare,
    comparePrior: q.comparePrior,
    dateFrom: q.dateFrom,
    dateTo: q.dateTo,
  } satisfies FinancialReportParams;
}

@ApiTags('Contabilidad — Estados financieros')
@RequiresApplication('contabilidad')
@Controller('contabilidad-financial-statements')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth('JWT-auth')
export class ContabilidadFinancialStatementsController {
  constructor(
    private readonly statements: ContabilidadFinancialStatementsOperationsService,
  ) {}

  @Get('balance-sheet')
  @ApiOperation({
    summary:
      'Estado de situación financiera (corriente / no corriente) con comparativo',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'periodId', required: false })
  @ApiQuery({ name: 'legalEntityId', required: false })
  @ApiQuery({ name: 'scope', required: false, enum: SCOPE_ENUM })
  @ApiQuery({ name: 'compare', required: false, enum: COMPARE_ENUM })
  @ApiQuery({ name: 'comparePrior', required: false, type: Boolean })
  @ApiQuery({ name: 'dateFrom', required: false })
  @ApiQuery({ name: 'dateTo', required: false })
  getBalanceSheet(
    @Query() query: Record<string, string | undefined>,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.statements.getBalanceSheet(
      applicationSlug,
      reportParams(query),
    );
  }

  @Get('income-statement')
  @ApiOperation({
    summary:
      'Estado de resultados por naturaleza o por función (formato SMV) con comparativo',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'periodId', required: false })
  @ApiQuery({ name: 'legalEntityId', required: false })
  @ApiQuery({ name: 'scope', required: false, enum: SCOPE_ENUM })
  @ApiQuery({ name: 'compare', required: false, enum: COMPARE_ENUM })
  @ApiQuery({ name: 'comparePrior', required: false, type: Boolean })
  @ApiQuery({ name: 'dateFrom', required: false })
  @ApiQuery({ name: 'dateTo', required: false })
  @ApiQuery({
    name: 'format',
    required: false,
    enum: ['NATURALEZA', 'FUNCION'],
  })
  getIncomeStatement(
    @Query() query: Record<string, string | undefined>,
    @Query('applicationSlug') applicationSlug?: string,
    @Query('format') format?: string,
  ) {
    return this.statements.getIncomeStatement(
      applicationSlug,
      reportParams(query),
      format,
    );
  }

  @Get('cash-flow')
  @ApiOperation({
    summary:
      'Estado de flujo de efectivo NIC 7 (método indirecto o directo), conciliado con la cuenta 10',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'periodId', required: false })
  @ApiQuery({ name: 'legalEntityId', required: false })
  @ApiQuery({ name: 'scope', required: false, enum: SCOPE_ENUM })
  @ApiQuery({ name: 'compare', required: false, enum: COMPARE_ENUM })
  @ApiQuery({ name: 'comparePrior', required: false, type: Boolean })
  @ApiQuery({ name: 'dateFrom', required: false })
  @ApiQuery({ name: 'dateTo', required: false })
  @ApiQuery({ name: 'method', required: false, enum: ['INDIRECT', 'DIRECT'] })
  getCashFlow(
    @Query() query: Record<string, string | undefined>,
    @Query('applicationSlug') applicationSlug?: string,
    @Query('method') method?: string,
  ) {
    return this.statements.getCashFlowStatement(
      applicationSlug,
      reportParams(query),
      method,
    );
  }

  @Get('export/excel')
  @ApiOperation({ summary: 'Exportar reportes financieros a Excel' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'type', required: true, enum: EXPORT_TYPES })
  @ApiQuery({ name: 'periodId', required: false })
  @ApiQuery({ name: 'legalEntityId', required: false })
  @ApiQuery({ name: 'scope', required: false, enum: SCOPE_ENUM })
  @ApiQuery({ name: 'compare', required: false, enum: COMPARE_ENUM })
  @ApiQuery({ name: 'dateFrom', required: false })
  @ApiQuery({ name: 'dateTo', required: false })
  @ApiQuery({
    name: 'format',
    required: false,
    enum: ['NATURALEZA', 'FUNCION'],
  })
  @ApiQuery({ name: 'method', required: false, enum: ['INDIRECT', 'DIRECT'] })
  @ApiQuery({ name: 'costCenterId', required: false })
  async exportExcel(
    @Query() query: Record<string, string | undefined>,
    @Res() res: Response,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    const { buffer, fileName } = await this.statements.exportExcel(
      applicationSlug,
      {
        ...reportParams(query),
        type: query.type,
        format: query.format,
        method: query.method,
        costCenterId: query.costCenterId,
      },
    );
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.send(buffer);
  }

  @Get('export/pdf')
  @ApiOperation({ summary: 'Exportar reportes financieros a PDF' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'type', required: true, enum: EXPORT_TYPES })
  @ApiQuery({ name: 'periodId', required: false })
  @ApiQuery({ name: 'legalEntityId', required: false })
  @ApiQuery({ name: 'scope', required: false, enum: SCOPE_ENUM })
  @ApiQuery({ name: 'compare', required: false, enum: COMPARE_ENUM })
  @ApiQuery({ name: 'dateFrom', required: false })
  @ApiQuery({ name: 'dateTo', required: false })
  @ApiQuery({
    name: 'format',
    required: false,
    enum: ['NATURALEZA', 'FUNCION'],
  })
  @ApiQuery({ name: 'method', required: false, enum: ['INDIRECT', 'DIRECT'] })
  @ApiQuery({ name: 'costCenterId', required: false })
  async exportPdf(
    @Query() query: Record<string, string | undefined>,
    @Res() res: Response,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    const { buffer, fileName } = await this.statements.exportPdf(
      applicationSlug,
      {
        ...reportParams(query),
        type: query.type,
        format: query.format,
        method: query.method,
        costCenterId: query.costCenterId,
      },
    );
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.send(buffer);
  }
}
