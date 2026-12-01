import ExcelJS from 'exceljs';
import type { FinancialAnalysisDto } from '../../domain/repositories/contabilidad-financial.repository';
import { buildFinancialStatementExcel } from './contabilidad-financial-export.util';

describe('Exporte Excel de reportes financieros', () => {
  it('lleva cabecera con razón social, RUC y periodo, y celdas numéricas', async () => {
    const data = {
      ratios: [
        {
          key: 'current_ratio',
          label: 'Liquidez corriente',
          value: '4.06',
          priorValue: '16.59',
          unit: 'ratio',
          description: '',
          formula: 'Activo corriente / Pasivo corriente',
        },
      ],
    } as unknown as FinancialAnalysisDto;
    const buffer = await buildFinancialStatementExcel(
      'financial-analysis',
      data,
      {
        ruc: '20601234565',
        legalName: 'Markap Homes S.A.C.',
        periodLabel: 'Febrero 2026',
        priorLabel: 'Enero 2026',
      },
    );
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);
    const sheet = wb.worksheets[0];
    const values = sheet
      .getSheetValues()
      .filter(Boolean)
      .map((r) => (r as ExcelJS.CellValue[]).slice(1));
    expect(values[0]).toEqual(['Markap Homes S.A.C.']);
    expect(values[1]).toEqual(['RUC: 20601234565']);
    expect(values[3]).toEqual([
      'Periodo: Febrero 2026 · Comparado con: Enero 2026',
    ]);
    const row = values.find((v) => v[0] === 'Liquidez corriente')!;
    expect(row.slice(0, 3)).toEqual(['Liquidez corriente', 4.06, 16.59]);
  });
});
