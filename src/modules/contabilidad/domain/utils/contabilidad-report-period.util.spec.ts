import {
  daysInclusive,
  parseReportCompare,
  resolveReportWindows,
} from './contabilidad-report-period.util';

describe('Selección de periodo de los reportes', () => {
  it('periodo con comparativo del mes anterior y del año anterior', () => {
    expect(
      resolveReportWindows({
        scope: 'PERIOD',
        compare: 'PRIOR_PERIOD',
        year: 2026,
        month: 1,
      }),
    ).toEqual({
      current: {
        dateFrom: '2026-01-01',
        dateTo: '2026-01-31',
        label: 'Enero 2026',
      },
      prior: {
        dateFrom: '2025-12-01',
        dateTo: '2025-12-31',
        label: 'Diciembre 2025',
      },
    });
    expect(
      resolveReportWindows({
        scope: 'PERIOD',
        compare: 'PRIOR_YEAR',
        year: 2026,
        month: 2,
      }).prior,
    ).toEqual({
      dateFrom: '2025-02-01',
      dateTo: '2025-02-28',
      label: 'Febrero 2025',
    });
  });

  it('acumulado del año', () => {
    const w = resolveReportWindows({
      scope: 'YTD',
      compare: 'PRIOR_PERIOD',
      year: 2026,
      month: 10,
    });
    expect(w.current).toEqual({
      dateFrom: '2026-01-01',
      dateTo: '2026-10-31',
      label: 'Enero – Octubre 2026',
    });
    expect(w.prior?.dateTo).toBe('2026-09-30');
    expect(
      resolveReportWindows({
        scope: 'YTD',
        compare: 'PRIOR_PERIOD',
        year: 2026,
        month: 1,
      }).prior,
    ).toEqual({
      dateFrom: '2025-01-01',
      dateTo: '2025-12-31',
      label: 'Enero – Diciembre 2025',
    });
  });

  it('rango con comparativo de igual duración', () => {
    const w = resolveReportWindows({
      scope: 'RANGE',
      compare: 'PRIOR_PERIOD',
      dateFrom: '2026-03-01',
      dateTo: '2026-03-10',
    });
    expect(w.current.label).toBe('01/03/2026 – 10/03/2026');
    expect(w.prior).toEqual({
      dateFrom: '2026-02-19',
      dateTo: '2026-02-28',
      label: '19/02/2026 – 28/02/2026',
    });
    expect(daysInclusive('2026-02-01', '2026-02-28')).toBe(28);
    expect(() =>
      resolveReportWindows({
        scope: 'RANGE',
        compare: 'NONE',
        dateFrom: '2026-03-10',
        dateTo: '2026-03-01',
      }),
    ).toThrow('La fecha inicial no puede ser posterior');
  });

  it('comparePrior=false (compatibilidad) equivale a sin comparación', () => {
    expect(parseReportCompare(undefined, 'false')).toBe('NONE');
    expect(parseReportCompare(undefined, undefined)).toBe('PRIOR_PERIOD');
  });
});
