import { BadRequestException } from '@nestjs/common';
import type {
  CashFlowMethod,
  IncomeStatementFormat,
} from '../../domain/constants/contabilidad-financial-statements.defaults';
import type { FinancialReportQuery } from '../../domain/repositories/contabilidad-financial.repository';
import {
  parseReportCompare,
  parseReportScope,
} from '../../domain/utils/contabilidad-report-period.util';

/** Parámetros HTTP comunes de los reportes financieros. */
export interface FinancialReportParams {
  periodId?: string;
  legalEntityId?: string;
  /** PERIOD (mes), YTD (acumulado del año) o RANGE (fechas). */
  scope?: string;
  /** PRIOR_PERIOD, PRIOR_YEAR o NONE. */
  compare?: string;
  /** Compatibilidad: comparePrior=false equivale a compare=NONE. */
  comparePrior?: string;
  dateFrom?: string;
  dateTo?: string;
}

export function buildFinancialReportQuery(
  params: FinancialReportParams,
): FinancialReportQuery {
  try {
    const scope = parseReportScope(params.scope);
    const periodId = params.periodId?.trim() || null;
    if (scope !== 'RANGE' && !periodId) {
      throw new Error('periodId es obligatorio.');
    }
    return {
      scope,
      compare: parseReportCompare(params.compare, params.comparePrior),
      periodId,
      legalEntityId: params.legalEntityId?.trim() || null,
      dateFrom: params.dateFrom?.trim() || null,
      dateTo: params.dateTo?.trim() || null,
    };
  } catch (e) {
    throw new BadRequestException(
      e instanceof Error ? e.message : 'Parámetros de reporte inválidos.',
    );
  }
}

export function parseIncomeStatementFormat(
  value?: string,
): IncomeStatementFormat {
  const v = value?.trim().toUpperCase();
  if (!v || v === 'NATURALEZA') return 'NATURALEZA';
  if (v === 'FUNCION') return 'FUNCION';
  throw new BadRequestException('format debe ser NATURALEZA o FUNCION.');
}

export function parseCashFlowMethod(value?: string): CashFlowMethod {
  const v = value?.trim().toUpperCase();
  if (!v || v === 'INDIRECT') return 'INDIRECT';
  if (v === 'DIRECT') return 'DIRECT';
  throw new BadRequestException('method debe ser INDIRECT o DIRECT.');
}
