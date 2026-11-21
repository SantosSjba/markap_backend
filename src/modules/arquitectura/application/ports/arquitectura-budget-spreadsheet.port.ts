import type {
  BudgetSheetDto,
  ImportedBudget,
} from '../../domain/repositories/arquitectura-project-budget.repository';

export interface ParsedArquitecturaBudgetWorkbook {
  sheetName: string;
  /** `MARKAP_SPACES` (costo + utilidad por línea) | `PRIZE` (metrado × P.U.) */
  format: 'MARKAP_SPACES' | 'PRIZE';
  budget: ImportedBudget;
  /** Observaciones para el usuario (ej. parciales vacíos en el Excel) */
  warnings: string[];
}

/** Lee los Excel de presupuesto de la clienta y arma el Excel de exportación. */
export abstract class ArquitecturaBudgetSpreadsheetPort {
  abstract parse(buffer: Buffer): ParsedArquitecturaBudgetWorkbook;
  abstract build(sheet: BudgetSheetDto): Promise<Buffer>;
}
