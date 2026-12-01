import {
  computeAnnualClosingPlan,
  formatClosingAmount,
  pluralize,
  laterClosedPeriods,
  sequentialClosingCheck,
  type ClosingPlanEntry,
} from './contabilidad-closing.util';

const p = (month: number, status: string, entryCount: number, year = 2026) => ({
  id: `${year}-${month}`,
  year,
  month,
  status,
  entryCount,
});

const compact = (entry: ClosingPlanEntry) =>
  entry.lines.map((l) => [l.accountCode, l.debit, l.credit]);

const totals = (entry: ClosingPlanEntry) => [
  Math.round(entry.lines.reduce((s, l) => s + l.debit, 0) * 100) / 100,
  Math.round(entry.lines.reduce((s, l) => s + l.credit, 0) * 100) / 100,
];

describe('Cierre mensual: orden', () => {
  it('bloquea si un mes anterior con asientos sigue abierto y entonces no cierra nada', () => {
    const periods = [
      p(12, 'CLOSED', 3, 2025),
      p(1, 'OPEN', 0),
      p(2, 'OPEN', 4),
      p(3, 'CLOSED', 2),
      p(4, 'OPEN', 0),
      p(5, 'OPEN', 1),
      p(6, 'OPEN', 9),
    ];
    const result = sequentialClosingCheck(periods, { year: 2026, month: 5 });
    expect(result.blocking.map((x) => x.id)).toEqual(['2026-2']);
    expect(result.autoClose).toEqual([]);
    expect(result.emptyEarlier.map((x) => x.id)).toEqual(['2026-1', '2026-4']);
  });

  it('sin bloqueos cierra junto los meses anteriores abiertos y vacíos (caso QA: dic con oct cerrado)', () => {
    const periods = [
      p(1, 'OPEN', 0, 2025),
      p(9, 'OPEN', 0),
      p(10, 'CLOSED', 12),
      p(11, 'OPEN', 0),
      p(12, 'OPEN', 4),
    ];
    const result = sequentialClosingCheck(periods, { year: 2026, month: 12 });
    expect(result.blocking).toEqual([]);
    expect(result.autoClose.map((x) => x.id)).toEqual([
      '2025-1',
      '2026-9',
      '2026-11',
    ]);
  });

  it('permite cerrar cuando los anteriores están cerrados', () => {
    const periods = [p(9, 'CLOSED', 5), p(10, 'OPEN', 8)];
    expect(sequentialClosingCheck(periods, { year: 2026, month: 10 })).toEqual({
      blocking: [],
      autoClose: [],
      emptyEarlier: [],
    });
  });

  it('reabrir solo si no hay periodos posteriores cerrados (incluye el año siguiente)', () => {
    const periods = [
      p(10, 'CLOSED', 5),
      p(11, 'CLOSED', 2),
      p(12, 'OPEN', 0),
      p(1, 'CLOSED', 0, 2027),
    ];
    expect(
      laterClosedPeriods(periods, { year: 2026, month: 10 }).map((x) => x.id),
    ).toEqual(['2026-11', '2027-1']);
    expect(laterClosedPeriods(periods, { year: 2027, month: 1 })).toEqual([]);
  });
});

describe('Cierre anual', () => {
  const balanceSheet = [
    { code: '1041', accountType: 'ASSET', balance: 10660 },
    { code: '1212', accountType: 'ASSET', balance: 2360 },
    { code: '40111', accountType: 'LIABILITY', balance: -360 },
    { code: '421', accountType: 'LIABILITY', balance: -1180 },
    { code: '501', accountType: 'EQUITY', balance: -5000 },
  ];
  const results = [
    { code: '601', accountType: 'EXPENSE', balance: 1000 },
    { code: '631', accountType: 'EXPENSE', balance: 500 },
    { code: '676', accountType: 'EXPENSE', balance: 20 },
    { code: '701', accountType: 'INCOME', balance: -8000 },
  ];

  it('cancela 6x/7x por 80–85 → 89 → 59 y registra la apertura', () => {
    const plan = computeAnnualClosingPlan({
      year: 2026,
      resultBalances: results,
      balanceSheetBalances: balanceSheet,
    });
    expect(plan.netIncome).toBe(6480);
    expect(plan.entries.map((e) => [e.kind, e.step])).toEqual([
      ['CIERRE', 'CUENTAS_DE_GESTION'],
      ['CIERRE', 'DETERMINACION_RESULTADO'],
      ['CIERRE', 'RESULTADO_ACUMULADO'],
      ['CIERRE', 'CIERRE_BALANCE'],
      ['APERTURA', 'APERTURA'],
    ]);
    const [management, result, retained, closing, opening] = plan.entries;
    expect(compact(management)).toEqual([
      ['601', 0, 1000],
      ['631', 0, 500],
      ['676', 0, 20],
      ['701', 8000, 0],
      ['801', 0, 8000],
      ['821', 1500, 0],
      ['851', 20, 0],
    ]);
    expect(compact(result)).toEqual([
      ['801', 8000, 0],
      ['821', 0, 8000],
      ['821', 6500, 0],
      ['831', 0, 6500],
      ['831', 6500, 0],
      ['841', 0, 6500],
      ['841', 6500, 0],
      ['851', 0, 6500],
      ['851', 6480, 0],
      ['891', 0, 6480],
    ]);
    expect(compact(retained)).toEqual([
      ['891', 6480, 0],
      ['591', 0, 6480],
    ]);
    expect(compact(closing)).toEqual([
      ['1041', 0, 10660],
      ['1212', 0, 2360],
      ['40111', 360, 0],
      ['421', 1180, 0],
      ['501', 5000, 0],
      ['591', 6480, 0],
    ]);
    expect(totals(closing)).toEqual([13020, 13020]);
    expect(compact(opening)).toEqual([
      ['1041', 10660, 0],
      ['1212', 2360, 0],
      ['40111', 0, 360],
      ['421', 0, 1180],
      ['501', 0, 5000],
      ['591', 0, 6480],
    ]);
    for (const entry of plan.entries) {
      const [d, c] = totals(entry);
      expect(d).toBe(c);
    }
  });

  it('traslada la pérdida a 592', () => {
    const plan = computeAnnualClosingPlan({
      year: 2026,
      resultBalances: [
        { code: '701', accountType: 'INCOME', balance: -100 },
        { code: '631', accountType: 'EXPENSE', balance: 300 },
      ],
      balanceSheetBalances: [
        { code: '1041', accountType: 'ASSET', balance: -200 },
      ],
    });
    expect(plan.netIncome).toBe(-200);
    const retained = plan.entries.find(
      (e) => e.step === 'RESULTADO_ACUMULADO',
    )!;
    expect(compact(retained)).toEqual([
      ['592', 200, 0],
      ['892', 0, 200],
    ]);
    const closing = plan.entries.find((e) => e.step === 'CIERRE_BALANCE')!;
    expect(compact(closing)).toEqual([
      ['1041', 200, 0],
      ['592', 0, 200],
    ]);
  });

  it('genera el asiento de destino y cancela la analítica contra 79', () => {
    const plan = computeAnnualClosingPlan({
      year: 2026,
      resultBalances: [
        {
          code: '631',
          accountType: 'EXPENSE',
          balance: 500,
          analyticalDestinationCode: '941',
        },
        {
          code: '636',
          accountType: 'EXPENSE',
          balance: 300,
          analyticalDestinationCode: '951',
        },
        { code: '704', accountType: 'INCOME', balance: -800 },
      ],
      balanceSheetBalances: [],
    });
    expect(plan.netIncome).toBe(0);
    const destino = plan.entries[0];
    expect(destino.kind).toBe('DESTINO');
    expect(compact(destino)).toEqual([
      ['941', 500, 0],
      ['951', 300, 0],
      ['791', 0, 800],
    ]);
    const analytical = plan.entries[1];
    expect(analytical.step).toBe('CANCELACION_ANALITICA');
    expect(compact(analytical)).toEqual([
      ['791', 800, 0],
      ['941', 0, 500],
      ['951', 0, 300],
    ]);
    expect(plan.entries.some((e) => e.step === 'RESULTADO_ACUMULADO')).toBe(
      false,
    );
  });

  it('no genera asientos cuando no hay nada que cerrar', () => {
    expect(
      computeAnnualClosingPlan({
        year: 2026,
        resultBalances: [],
        balanceSheetBalances: [],
      }),
    ).toEqual({ year: 2026, netIncome: 0, entries: [] });
  });

  it('rechaza analíticas que no cuadran con 79', () => {
    expect(() =>
      computeAnnualClosingPlan({
        year: 2026,
        resultBalances: [
          { code: '941', accountType: 'ANALYTICAL', balance: 100 },
        ],
        balanceSheetBalances: [],
      }),
    ).toThrow(
      'Las cuentas analíticas (elemento 9) no cuadran con la cuenta 79: diferencia 100.00.',
    );
  });

  it('rechaza el cierre si quedan resultados de ejercicios anteriores sin cerrar', () => {
    expect(() =>
      computeAnnualClosingPlan({
        year: 2026,
        resultBalances: [],
        balanceSheetBalances: [
          { code: '1041', accountType: 'ASSET', balance: 50 },
        ],
      }),
    ).toThrow(
      /Las cuentas de balance no cuadran al cierre \(diferencia 50.00\)/,
    );
  });
});

describe('Cierre: textos', () => {
  it('montos con separador de miles', () => {
    expect(formatClosingAmount(3161.8)).toBe('S/ 3,161.80');
    expect(formatClosingAmount(1234567.456)).toBe('S/ 1,234,567.46');
    expect(formatClosingAmount(-950)).toBe('S/ -950.00');
    expect(formatClosingAmount(-0.001)).toBe('S/ 0.00');
  });
  it('plurales', () => {
    expect(pluralize(1, 'asiento', 'asientos')).toBe('1 asiento');
    expect(pluralize(3, 'asiento', 'asientos')).toBe('3 asientos');
  });
});
