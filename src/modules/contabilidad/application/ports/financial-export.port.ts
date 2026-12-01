import type {
  BalanceSheetDto,
  CashFlowStatementDto,
  FinancialAnalysisDto,
  IncomeStatementDto,
} from '../../domain/repositories/contabilidad-financial.repository';
import type {
  InventoryFormat131Dto,
  InventoryValuedBalanceDto,
} from '../../domain/repositories/contabilidad-inventory.repository';
import type { TrialBalanceDto } from '../../domain/repositories/contabilidad-reports.repository';

export type FinancialExportType =
  | 'balance-sheet'
  | 'income-statement'
  | 'trial-balance'
  | 'cash-flow'
  | 'financial-analysis';

export type InventoryExportType = 'format-13-1' | 'valued-balance';

/** Cabecera de todo exporte: empresa (RUC) y periodo. */
export interface FinancialExportHeader {
  ruc: string;
  legalName: string;
  periodLabel: string;
  priorLabel?: string | null;
  /** Detalle adicional (formato del EERR, método del flujo, centro de costo…). */
  subtitle?: string | null;
}

export type FinancialExportData =
  | BalanceSheetDto
  | IncomeStatementDto
  | TrialBalanceDto
  | CashFlowStatementDto
  | FinancialAnalysisDto;

export type InventoryExportData =
  | InventoryFormat131Dto
  | InventoryValuedBalanceDto;

export abstract class FinancialExportPort {
  abstract excel(
    type: FinancialExportType,
    data: FinancialExportData,
    header: FinancialExportHeader,
  ): Promise<Buffer>;
  abstract pdf(
    type: FinancialExportType,
    data: FinancialExportData,
    header: FinancialExportHeader,
  ): Promise<Buffer>;
  abstract inventoryExcel(
    type: InventoryExportType,
    data: InventoryExportData,
    header: FinancialExportHeader,
  ): Promise<Buffer>;
}
