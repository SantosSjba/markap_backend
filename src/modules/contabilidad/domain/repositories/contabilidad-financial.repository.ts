import type {
  MonthlyResultRowDto,
  MonthlyResultTotalsDto,
} from '../utils/contabilidad-monthly-series.util';
import type {
  BalanceClassification,
  CashFlowActivity,
  CashFlowMethod,
  FinancialReportCompare,
  FinancialReportScope,
  IncomeStatementFormat,
  IncomeStatementRowKey,
} from '../constants/contabilidad-financial-statements.defaults';

export const CONTABILIDAD_FINANCIAL_REPOSITORY = Symbol(
  'ContabilidadFinancialRepository',
);

/** Consulta común de los reportes financieros. */
export interface FinancialReportQuery {
  /** Entidad (RUC). Si se indica periodId, debe coincidir con la del periodo. */
  legalEntityId?: string | null;
  scope: FinancialReportScope;
  compare: FinancialReportCompare;
  /** Periodo ancla para PERIOD y YTD (opcional en RANGE). */
  periodId?: string | null;
  /** Rango (RANGE), AAAA-MM-DD inclusive. */
  dateFrom?: string | null;
  dateTo?: string | null;
}

export interface FinancialReportWindowDto {
  dateFrom: string;
  dateTo: string;
  label: string;
}

/** Selección resuelta: se devuelve en todos los reportes. */
export interface FinancialReportSelectionDto {
  legalEntityId: string;
  ruc: string;
  legalName: string;
  scope: FinancialReportScope;
  compare: FinancialReportCompare;
  periodId: string | null;
  year: number;
  month: number;
  current: FinancialReportWindowDto;
  prior: FinancialReportWindowDto | null;
}

export interface FinancialStatementLineDto {
  accountId: string;
  accountCode: string;
  accountName: string;
  accountType: string;
  level: number;
  amount: string;
  priorAmount: string | null;
  /** Solo activo y pasivo: CURRENT / NON_CURRENT. */
  classification?: BalanceClassification | null;
}

export interface BalanceSheetSectionDto {
  lines: FinancialStatementLineDto[];
  total: string;
  priorTotal?: string | null;
}

export interface BalanceSheetGroupDto extends BalanceSheetSectionDto {
  current: BalanceSheetSectionDto;
  nonCurrent: BalanceSheetSectionDto;
}

export interface BalanceSheetDto {
  selection: FinancialReportSelectionDto;
  periodId: string | null;
  priorPeriodId: string | null;
  year: number;
  month: number;
  asOfLabel: string;
  /** Fecha de corte (AAAA-MM-DD). */
  asOf: string;
  priorAsOf: string | null;
  assets: BalanceSheetGroupDto;
  liabilities: BalanceSheetGroupDto;
  equity: BalanceSheetSectionDto;
  /** Resultado del ejercicio en curso hasta la fecha de corte. */
  netIncomePeriod: string;
  /** Resultados de ejercicios anteriores aún no cerrados (0 si están cerrados). */
  priorYearsResult: string;
  totalLiabilitiesAndEquity: string;
  priorTotalLiabilitiesAndEquity: string | null;
  isBalanced: boolean;
  difference: string;
}

export interface IncomeStatementAccountDto {
  accountId: string;
  accountCode: string;
  accountName: string;
  amount: string;
  priorAmount: string | null;
}

export interface IncomeStatementRowDto {
  key: IncomeStatementRowKey;
  label: string;
  kind: 'line' | 'subtotal' | 'total';
  /** Haber − debe: positivo aumenta el resultado, negativo lo reduce. */
  amount: string;
  priorAmount: string | null;
  accounts: IncomeStatementAccountDto[];
}

export interface IncomeStatementDto {
  selection: FinancialReportSelectionDto;
  format: IncomeStatementFormat;
  formatLabel: string;
  periodId: string | null;
  priorPeriodId: string | null;
  year: number;
  month: number;
  rows: IncomeStatementRowDto[];
  /** Ingresos (elemento 7 sin 79) por cuenta, saldo acreedor. */
  income: BalanceSheetSectionDto;
  /** Gastos (elemento 6, 87, 88) por cuenta, saldo deudor. */
  expenses: BalanceSheetSectionDto;
  netIncome: string;
  priorNetIncome: string | null;
}

export interface CashFlowLineDto {
  key: string;
  label: string;
  amount: string;
  priorAmount: string | null;
}

export interface CashFlowSectionDto {
  activity: CashFlowActivity;
  label: string;
  lines: CashFlowLineDto[];
  total: string;
  priorTotal: string | null;
}

export interface CashFlowStatementDto {
  selection: FinancialReportSelectionDto;
  method: CashFlowMethod;
  methodLabel: string;
  periodId: string | null;
  priorPeriodId: string | null;
  year: number;
  month: number;
  sections: CashFlowSectionDto[];
  /** Atajos (mismas líneas que en sections). */
  operating: CashFlowLineDto[];
  investing: CashFlowLineDto[];
  financing: CashFlowLineDto[];
  netCashChange: string;
  priorNetCashChange: string | null;
  /** Saldo de la clase 10 al inicio y al cierre de la ventana. */
  openingCash: string;
  closingCash: string;
  priorOpeningCash: string | null;
  priorClosingCash: string | null;
  /** openingCash + netCashChange = closingCash. */
  reconciles: boolean;
  difference: string;
}

export interface FinancialRatioDto {
  key: string;
  label: string;
  value: string | null;
  priorValue: string | null;
  unit: 'ratio' | 'percent' | 'times' | 'days';
  description: string;
  formula: string;
}

export interface FinancialAnalysisDto {
  selection: FinancialReportSelectionDto;
  periodId: string | null;
  priorPeriodId: string | null;
  year: number;
  month: number;
  ratios: FinancialRatioDto[];
}

/** Saldos clave a una fecha (KPIs del inicio). */
export interface MonthlyResultsDto {
  year: number;
  legalEntityId: string;
  ruc: string;
  legalName: string;
  months: MonthlyResultRowDto[];
  totals: MonthlyResultTotalsDto;
}

export interface FinancialKeyBalancesDto {
  cash: number;
  receivables: number;
  payables: number;
  inventories: number;
  currentAssets: number;
  currentLiabilities: number;
  totalAssets: number;
  totalLiabilities: number;
  equity: number;
}

/** Balance de comprobación (sumas y saldos). */
export interface FinancialTrialBalanceLineDto {
  accountId: string;
  accountCode: string;
  accountName: string;
  accountType: string;
  accountTypeLabel: string;
  openingBalance: string;
  totalDebit: string;
  totalCredit: string;
  balance: string;
}

export interface FinancialTrialBalanceDto {
  lines: FinancialTrialBalanceLineDto[];
  totalDebit: string;
  totalCredit: string;
}

/** El cierre de periodos vive en contabilidad-closing.repository.ts. */
export interface ContabilidadFinancialRepository {
  /** Resuelve entidad, periodo y ventanas de la consulta. */
  resolveSelection(
    applicationId: string,
    query: FinancialReportQuery,
  ): Promise<FinancialReportSelectionDto>;

  balanceSheet(
    applicationId: string,
    query: FinancialReportQuery,
  ): Promise<BalanceSheetDto>;

  incomeStatement(
    applicationId: string,
    query: FinancialReportQuery,
    format?: IncomeStatementFormat,
  ): Promise<IncomeStatementDto>;

  cashFlow(
    applicationId: string,
    query: FinancialReportQuery,
    method?: CashFlowMethod,
  ): Promise<CashFlowStatementDto>;

  financialAnalysis(
    applicationId: string,
    query: FinancialReportQuery,
  ): Promise<FinancialAnalysisDto>;

  /** Ingresos, gastos y resultado de cada mes del año (una sola consulta HTTP). */
  monthlyResults(
    applicationId: string,
    query: { legalEntityId?: string | null; year: number },
  ): Promise<MonthlyResultsDto>;

  keyBalances(
    applicationId: string,
    legalEntityId: string,
    asOf: string,
  ): Promise<FinancialKeyBalancesDto>;

  /** Sumas y saldos de la ventana; con centro de costo es analítico. */
  trialBalance(
    applicationId: string,
    legalEntityId: string,
    dateFrom: string,
    dateTo: string,
    costCenterId?: string | null,
  ): Promise<FinancialTrialBalanceDto>;

  /** Compatibilidad: balance del periodo (priorPeriodId null = sin comparativo). */
  getBalanceSheet(
    applicationId: string,
    periodId: string,
    priorPeriodId?: string | null,
  ): Promise<BalanceSheetDto>;

  /** Compatibilidad: EERR del mes (priorPeriodId null = sin comparativo). */
  getIncomeStatement(
    applicationId: string,
    periodId: string,
    priorPeriodId?: string | null,
  ): Promise<IncomeStatementDto>;

  getCashFlowStatement(
    applicationId: string,
    periodId: string,
    priorPeriodId?: string | null,
  ): Promise<CashFlowStatementDto>;

  /** Periodo anterior de la misma entidad legal. */
  findPriorPeriodId(
    applicationId: string,
    periodId: string,
  ): Promise<string | null>;
}
