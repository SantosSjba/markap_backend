import { Injectable } from '@nestjs/common';
import {
  FinancialExportPort,
  type FinancialExportData,
  type FinancialExportHeader,
  type FinancialExportType,
  type InventoryExportData,
  type InventoryExportType,
} from '../../application/ports/financial-export.port';
import {
  buildFinancialStatementExcel,
  buildFinancialStatementPdf,
  buildInventoryExcel,
} from './contabilidad-financial-export.util';

@Injectable()
export class FinancialExportAdapter extends FinancialExportPort {
  excel(
    type: FinancialExportType,
    data: FinancialExportData,
    header: FinancialExportHeader,
  ) {
    return buildFinancialStatementExcel(type, data, header);
  }
  pdf(
    type: FinancialExportType,
    data: FinancialExportData,
    header: FinancialExportHeader,
  ) {
    return buildFinancialStatementPdf(type, data, header);
  }
  inventoryExcel(
    type: InventoryExportType,
    data: InventoryExportData,
    header: FinancialExportHeader,
  ) {
    return buildInventoryExcel(type, data, header);
  }
}
