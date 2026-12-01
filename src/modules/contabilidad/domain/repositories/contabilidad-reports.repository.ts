import type {
  FinancialAnalysisDto,
  FinancialReportQuery,
  FinancialReportSelectionDto,
  FinancialTrialBalanceLineDto,
  MonthlyResultsDto,
} from './contabilidad-financial.repository';

export const CONTABILIDAD_REPORTS_REPOSITORY = Symbol(
  'ContabilidadReportsRepository',
);

export interface ContabilidadDashboardKpiDto {
  key: string;
  label: string;
  value: string;
  /** Valor de la ventana comparativa (null sin comparativo o si no aplica). */
  priorValue?: string | null;
  format: 'money' | 'number' | 'percent' | 'text';
  hint?: string | null;
}

export interface ContabilidadDashboardActivityDto {
  id: string;
  title: string;
  detail: string;
  occurredAt: string;
  tone: 'primary' | 'success' | 'muted';
}

export interface ContabilidadDashboardDto {
  selection: FinancialReportSelectionDto;
  /** Periodo ancla (null con rango de fechas). */
  periodId: string | null;
  legalEntityId: string;
  year: number;
  month: number;
  periodLabel: string;
  /** Fecha de corte de los saldos (último día del periodo). */
  asOf: string;
  /** Fecha de corte del comparativo (null sin comparativo). */
  priorAsOf: string | null;
  kpis: ContabilidadDashboardKpiDto[];
  recentActivity: ContabilidadDashboardActivityDto[];
}

export type TrialBalanceLineDto = FinancialTrialBalanceLineDto;

export interface TrialBalanceDto {
  selection: FinancialReportSelectionDto;
  periodId: string | null;
  year: number;
  month: number;
  lines: TrialBalanceLineDto[];
  totalDebit: string;
  totalCredit: string;
  /** null cuando hay filtro por centro de costo (reporte analítico, no cuadra por definición). */
  isBalanced: boolean | null;
  isAnalytical: boolean;
  costCenterId: string | null;
  costCenterLabel: string | null;
}

export type {
  FinancialAnalysisDto,
  FinancialRatioDto,
} from './contabilidad-financial.repository';

export interface CashFlowTreasuryRowDto {
  movementType: string;
  label: string;
  inAmount: string;
  outAmount: string;
  netAmount: string;
}

export interface CashFlowTreasuryDto {
  periodId: string;
  year: number;
  month: number;
  rows: CashFlowTreasuryRowDto[];
  totalIn: string;
  totalOut: string;
  netChange: string;
  cashIn: string;
  cashOut: string;
  bankIn: string;
  bankOut: string;
}

export interface ContabilidadReportsRepository {
  getDashboard(
    applicationId: string,
    query: FinancialReportQuery,
  ): Promise<ContabilidadDashboardDto>;
  monthlyResults(
    applicationId: string,
    query: { legalEntityId?: string | null; year: number },
  ): Promise<MonthlyResultsDto>;
  getTrialBalance(
    applicationId: string,
    query: FinancialReportQuery,
    costCenterId?: string | null,
  ): Promise<TrialBalanceDto>;
  getFinancialAnalysis(
    applicationId: string,
    query: FinancialReportQuery,
  ): Promise<FinancialAnalysisDto>;
  getCashFlowTreasury(
    applicationId: string,
    periodId: string,
  ): Promise<CashFlowTreasuryDto>;
}
