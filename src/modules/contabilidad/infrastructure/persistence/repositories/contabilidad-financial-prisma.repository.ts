import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../../shared/infrastructure/database/prisma/prisma.service';
import {
  type CashFlowMethod,
  CONTABILIDAD_CASH_FLOW_METHOD_LABELS,
  CONTABILIDAD_INCOME_STATEMENT_FORMAT_LABELS,
  type IncomeStatementFormat,
} from '../../../domain/constants/contabilidad-financial-statements.defaults';
import type {
  BalanceSheetDto,
  CashFlowStatementDto,
  ContabilidadFinancialRepository,
  FinancialAnalysisDto,
  FinancialKeyBalancesDto,
  FinancialReportQuery,
  FinancialReportSelectionDto,
  FinancialTrialBalanceDto,
  IncomeStatementDto,
  MonthlyResultsDto,
} from '../../../domain/repositories/contabilidad-financial.repository';
import { buildMonthlyResultSeries } from '../../../domain/utils/contabilidad-monthly-series.util';
import {
  formatPenAmount,
  roundPenAmount,
} from '../../../domain/utils/contabilidad-journal-amounts';
import {
  periodWindow,
  resolveReportWindows,
} from '../../../domain/utils/contabilidad-report-period.util';
import {
  computeFinancialRatios,
  ContabilidadStatementsEngine,
} from '../../../domain/utils/contabilidad-statements-engine';
import { ContabilidadPrismaLedgerReader } from './contabilidad-ledger-prisma.reader';

@Injectable()
export class ContabilidadFinancialPrismaRepository implements ContabilidadFinancialRepository {
  constructor(private readonly prisma: PrismaService) {}

  private engine(applicationId: string, legalEntityId: string) {
    return new ContabilidadStatementsEngine(
      new ContabilidadPrismaLedgerReader(
        this.prisma,
        applicationId,
        legalEntityId,
      ),
    );
  }

  async resolveSelection(
    applicationId: string,
    query: FinancialReportQuery,
  ): Promise<FinancialReportSelectionDto> {
    let legalEntityId = query.legalEntityId?.trim() || null;
    let year = 0;
    let month = 0;
    let periodId: string | null = null;

    if (query.periodId?.trim()) {
      const period = await this.prisma.contabilidadPeriod.findFirst({
        where: { applicationId, id: query.periodId.trim() },
        select: { id: true, year: true, month: true, legalEntityId: true },
      });
      if (!period) throw new Error('Periodo contable no encontrado.');
      if (legalEntityId && legalEntityId !== period.legalEntityId) {
        throw new Error(
          'El periodo seleccionado no pertenece a la empresa (RUC) elegida.',
        );
      }
      legalEntityId = period.legalEntityId;
      periodId = period.id;
      year = period.year;
      month = period.month;
    } else if (query.scope !== 'RANGE') {
      throw new Error('Seleccione un periodo contable.');
    }

    const entity = await this.prisma.contabilidadLegalEntity.findFirst({
      where: legalEntityId
        ? { applicationId, id: legalEntityId }
        : { applicationId, isDefault: true },
      select: { id: true, ruc: true, legalName: true },
    });
    if (!entity) throw new Error('Empresa (RUC) no encontrada.');

    const windows = resolveReportWindows({
      scope: query.scope,
      compare: query.compare,
      year,
      month,
      dateFrom: query.dateFrom,
      dateTo: query.dateTo,
    });
    if (query.scope === 'RANGE') {
      year = Number(windows.current.dateTo.slice(0, 4));
      month = Number(windows.current.dateTo.slice(5, 7));
    }

    return {
      legalEntityId: entity.id,
      ruc: entity.ruc,
      legalName: entity.legalName,
      scope: query.scope,
      compare: query.compare,
      periodId,
      year,
      month,
      current: windows.current,
      prior: windows.prior,
    };
  }

  /** Periodo de la entidad que contiene la fecha (para el comparativo). */
  private async periodIdAt(
    applicationId: string,
    selection: FinancialReportSelectionDto,
    date: string | null | undefined,
  ): Promise<string | null> {
    if (!date || selection.scope === 'RANGE') return null;
    const period = await this.prisma.contabilidadPeriod.findFirst({
      where: {
        applicationId,
        legalEntityId: selection.legalEntityId,
        year: Number(date.slice(0, 4)),
        month: Number(date.slice(5, 7)),
      },
      select: { id: true },
    });
    return period?.id ?? null;
  }

  async monthlyResults(
    applicationId: string,
    query: { legalEntityId?: string | null; year: number },
  ): Promise<MonthlyResultsDto> {
    const selection = await this.resolveSelection(applicationId, {
      scope: 'RANGE',
      compare: 'NONE',
      legalEntityId: query.legalEntityId ?? null,
      dateFrom: `${query.year}-01-01`,
      dateTo: `${query.year}-12-31`,
    });
    // Un solo motor: el catálogo de cuentas se lee una vez para los 12 meses.
    const engine = this.engine(applicationId, selection.legalEntityId);
    const months = await Promise.all(
      Array.from({ length: 12 }, async (_, i) => {
        const w = periodWindow(query.year, i + 1);
        return {
          month: i + 1,
          dateFrom: w.dateFrom,
          dateTo: w.dateTo,
          snapshot: await engine.incomeSnapshot(
            w.dateFrom,
            w.dateTo,
            'NATURALEZA',
          ),
        };
      }),
    );
    return {
      year: query.year,
      legalEntityId: selection.legalEntityId,
      ruc: selection.ruc,
      legalName: selection.legalName,
      ...buildMonthlyResultSeries(query.year, months),
    };
  }

  async balanceSheet(
    applicationId: string,
    query: FinancialReportQuery,
  ): Promise<BalanceSheetDto> {
    const selection = await this.resolveSelection(applicationId, query);
    const engine = this.engine(applicationId, selection.legalEntityId);
    const [current, prior, priorPeriodId] = await Promise.all([
      engine.balanceSnapshot(selection.current.dateTo),
      selection.prior
        ? engine.balanceSnapshot(selection.prior.dateTo)
        : Promise.resolve(null),
      this.periodIdAt(applicationId, selection, selection.prior?.dateTo),
    ]);
    const merged = ContabilidadStatementsEngine.mergeBalance(current, prior);
    const totalLiabEquity = current.liabilities + current.equity;
    const difference = roundPenAmount(current.assets - totalLiabEquity);
    return {
      selection,
      periodId: selection.periodId,
      priorPeriodId,
      year: selection.year,
      month: selection.month,
      asOfLabel: selection.current.label,
      asOf: selection.current.dateTo,
      priorAsOf: selection.prior?.dateTo ?? null,
      ...merged,
      netIncomePeriod: formatPenAmount(current.currentYearResult),
      priorYearsResult: formatPenAmount(current.priorYearsUnclosed),
      totalLiabilitiesAndEquity: formatPenAmount(totalLiabEquity),
      priorTotalLiabilitiesAndEquity: prior
        ? formatPenAmount(prior.liabilities + prior.equity)
        : null,
      isBalanced: Math.abs(difference) < 0.01,
      difference: formatPenAmount(difference),
    };
  }

  async incomeStatement(
    applicationId: string,
    query: FinancialReportQuery,
    format: IncomeStatementFormat = 'NATURALEZA',
  ): Promise<IncomeStatementDto> {
    const selection = await this.resolveSelection(applicationId, query);
    const engine = this.engine(applicationId, selection.legalEntityId);
    const [current, prior, priorPeriodId] = await Promise.all([
      engine.incomeSnapshot(
        selection.current.dateFrom,
        selection.current.dateTo,
        format,
      ),
      selection.prior
        ? engine.incomeSnapshot(
            selection.prior.dateFrom,
            selection.prior.dateTo,
            format,
          )
        : Promise.resolve(null),
      this.periodIdAt(applicationId, selection, selection.prior?.dateTo),
    ]);
    const merged = ContabilidadStatementsEngine.mergeIncome(
      format,
      current,
      prior,
    );
    return {
      selection,
      format,
      formatLabel: CONTABILIDAD_INCOME_STATEMENT_FORMAT_LABELS[format],
      periodId: selection.periodId,
      priorPeriodId,
      year: selection.year,
      month: selection.month,
      ...merged,
      netIncome: formatPenAmount(current.netIncome),
      priorNetIncome: prior ? formatPenAmount(prior.netIncome) : null,
    };
  }

  async cashFlow(
    applicationId: string,
    query: FinancialReportQuery,
    method: CashFlowMethod = 'INDIRECT',
  ): Promise<CashFlowStatementDto> {
    const selection = await this.resolveSelection(applicationId, query);
    const engine = this.engine(applicationId, selection.legalEntityId);
    const [current, prior, priorPeriodId] = await Promise.all([
      engine.cashFlowSnapshot(
        selection.current.dateFrom,
        selection.current.dateTo,
        method,
      ),
      selection.prior
        ? engine.cashFlowSnapshot(
            selection.prior.dateFrom,
            selection.prior.dateTo,
            method,
          )
        : Promise.resolve(null),
      this.periodIdAt(applicationId, selection, selection.prior?.dateTo),
    ]);
    const sections = ContabilidadStatementsEngine.mergeCashFlow(
      method,
      current,
      prior,
    );
    const difference = roundPenAmount(
      current.openingCash + current.net - current.closingCash,
    );
    return {
      selection,
      method,
      methodLabel: CONTABILIDAD_CASH_FLOW_METHOD_LABELS[method],
      periodId: selection.periodId,
      priorPeriodId,
      year: selection.year,
      month: selection.month,
      sections,
      operating: sections[0].lines,
      investing: sections[1].lines,
      financing: sections[2].lines,
      netCashChange: formatPenAmount(current.net),
      priorNetCashChange: prior ? formatPenAmount(prior.net) : null,
      openingCash: formatPenAmount(current.openingCash),
      closingCash: formatPenAmount(current.closingCash),
      priorOpeningCash: prior ? formatPenAmount(prior.openingCash) : null,
      priorClosingCash: prior ? formatPenAmount(prior.closingCash) : null,
      reconciles: Math.abs(difference) < 0.01,
      difference: formatPenAmount(difference),
    };
  }

  async financialAnalysis(
    applicationId: string,
    query: FinancialReportQuery,
  ): Promise<FinancialAnalysisDto> {
    const selection = await this.resolveSelection(applicationId, query);
    const engine = this.engine(applicationId, selection.legalEntityId);
    const [current, prior, priorPeriodId] = await Promise.all([
      engine.ratioInput(selection.current.dateFrom, selection.current.dateTo),
      selection.prior
        ? engine.ratioInput(selection.prior.dateFrom, selection.prior.dateTo)
        : Promise.resolve(null),
      this.periodIdAt(applicationId, selection, selection.prior?.dateTo),
    ]);
    return {
      selection,
      periodId: selection.periodId,
      priorPeriodId,
      year: selection.year,
      month: selection.month,
      ratios: computeFinancialRatios(current, prior),
    };
  }

  keyBalances(
    applicationId: string,
    legalEntityId: string,
    asOf: string,
  ): Promise<FinancialKeyBalancesDto> {
    return this.engine(applicationId, legalEntityId).keyBalances(asOf);
  }

  trialBalance(
    applicationId: string,
    legalEntityId: string,
    dateFrom: string,
    dateTo: string,
    costCenterId?: string | null,
  ): Promise<FinancialTrialBalanceDto> {
    return this.engine(applicationId, legalEntityId).trialBalance(
      dateFrom,
      dateTo,
      costCenterId,
    );
  }

  // -- Compatibilidad (cierre, renta) -----------------------------------------

  private legacyQuery(
    periodId: string,
    priorPeriodId?: string | null,
  ): FinancialReportQuery {
    return {
      scope: 'PERIOD',
      compare: priorPeriodId === null ? 'NONE' : 'PRIOR_PERIOD',
      periodId,
    };
  }

  getBalanceSheet(
    applicationId: string,
    periodId: string,
    priorPeriodId?: string | null,
  ): Promise<BalanceSheetDto> {
    return this.balanceSheet(
      applicationId,
      this.legacyQuery(periodId, priorPeriodId),
    );
  }

  getIncomeStatement(
    applicationId: string,
    periodId: string,
    priorPeriodId?: string | null,
  ): Promise<IncomeStatementDto> {
    return this.incomeStatement(
      applicationId,
      this.legacyQuery(periodId, priorPeriodId),
    );
  }

  getCashFlowStatement(
    applicationId: string,
    periodId: string,
    priorPeriodId?: string | null,
  ): Promise<CashFlowStatementDto> {
    return this.cashFlow(
      applicationId,
      this.legacyQuery(periodId, priorPeriodId),
    );
  }

  async findPriorPeriodId(
    applicationId: string,
    periodId: string,
  ): Promise<string | null> {
    const period = await this.prisma.contabilidadPeriod.findFirst({
      where: { applicationId, id: periodId },
      select: { year: true, month: true, legalEntityId: true },
    });
    if (!period) return null;
    const prior = await this.prisma.contabilidadPeriod.findFirst({
      where: {
        applicationId,
        legalEntityId: period.legalEntityId,
        year: period.month <= 1 ? period.year - 1 : period.year,
        month: period.month <= 1 ? 12 : period.month - 1,
      },
      select: { id: true },
    });
    return prior?.id ?? null;
  }
}
