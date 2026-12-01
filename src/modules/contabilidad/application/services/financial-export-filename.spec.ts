import { financialExportFileName } from './financial-export-filename';

describe('Nombre de archivo de exportes', () => {
  it('usa RUC y periodo legible, nunca identificadores internos', () => {
    const base = { ruc: '20601234565', dateFrom: '2026-01-01' };
    expect(
      financialExportFileName(
        'income-statement',
        {
          ...base,
          scope: 'PERIOD',
          dateTo: '2026-10-31',
          suffix: 'por-funcion',
        },
        'xlsx',
      ),
    ).toBe('estado-resultados_20601234565_2026-10_por-funcion.xlsx');
    expect(
      financialExportFileName(
        'balance-sheet',
        { ...base, scope: 'YTD', dateTo: '2026-10-31' },
        'pdf',
      ),
    ).toBe('estado-situacion-financiera_20601234565_2026-01-a-2026-10.pdf');
    expect(
      financialExportFileName(
        'cash-flow',
        {
          ...base,
          scope: 'RANGE',
          dateFrom: '2026-03-01',
          dateTo: '2026-10-15',
        },
        'xlsx',
      ),
    ).toBe('flujo-efectivo_20601234565_2026-03-01-a-2026-10-15.xlsx');
  });
});
