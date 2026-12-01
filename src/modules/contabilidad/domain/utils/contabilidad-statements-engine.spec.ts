import {
  ContabilidadStatementsEngine,
  computeFinancialRatios,
  InMemoryLedgerReader,
  type InMemoryLedgerEntry,
  type LedgerAccount,
} from './contabilidad-statements-engine';

/**
 * Libro de referencia (valores en soles):
 * 2025: capital 10,000; venta 1,000 + IGV; cobranza; gastos 300 + 100 (dic).
 *       Resultado 2025 = 600. Cierre anual (CIERRE) y apertura 2026 (APERTURA).
 * 2026: compra 500 + IGV con ingreso a almacén (61); venta 2,000 + IGV con
 *       costo 300; equipo 1,200; depreciación 20; préstamo 3,000; intereses 50;
 *       servicios 200 + IGV en caja; pago a proveedor; cobranza 1,000;
 *       impuesto a la renta 100; venta errónea 100 revertida (par REVERSED).
 */
const acc = (
  code: string,
  accountType: string,
  name = code,
  analyticalDestinationCode: string | null = null,
): LedgerAccount => ({
  id: code,
  code,
  name,
  accountType,
  level: code.length - 1,
  analyticalDestinationCode,
});

const ACCOUNTS: LedgerAccount[] = [
  acc('1011', 'ASSET', 'Caja'),
  acc('1041', 'ASSET', 'Cuentas corrientes operativas'),
  acc('1212', 'ASSET', 'Emitidas en cartera'),
  acc('201', 'ASSET', 'Mercaderías'),
  acc('3361', 'ASSET', 'Equipo'),
  acc('3936', 'ASSET', 'Depreciación acumulada'),
  acc('40111', 'LIABILITY', 'IGV'),
  acc('40171', 'LIABILITY', 'Renta de tercera'),
  acc('421', 'LIABILITY', 'Facturas por pagar'),
  acc('451', 'LIABILITY', 'Préstamos'),
  acc('501', 'EQUITY', 'Capital'),
  acc('591', 'EQUITY', 'Utilidades no distribuidas'),
  acc('592', 'EQUITY', 'Pérdidas acumuladas'),
  acc('601', 'EXPENSE', 'Compras'),
  acc('611', 'EXPENSE', 'Variación de mercaderías'),
  acc('621', 'EXPENSE', 'Remuneraciones', '941'),
  acc('636', 'EXPENSE', 'Servicios básicos', '951'),
  acc('673', 'EXPENSE', 'Intereses'),
  acc('681', 'EXPENSE', 'Depreciación'),
  acc('691', 'EXPENSE', 'Costo de ventas'),
  acc('701', 'INCOME', 'Ventas'),
  acc('881', 'EXPENSE', 'Impuesto a la renta'),
  acc('791', 'ANALYTICAL', 'Cargas imputables'),
  acc('941', 'ANALYTICAL', 'Gastos administrativos'),
];

let seq = 0;
const entry = (
  date: string,
  lines: [string, number, number][],
  extra: Partial<InMemoryLedgerEntry> = {},
): InMemoryLedgerEntry => ({
  id: extra.id ?? `E${++seq}`,
  date,
  status: 'POSTED',
  entryKind: 'NORMAL',
  ...extra,
  lines: lines.map(([accountId, debit, credit]) => ({
    accountId,
    debit,
    credit,
  })),
});

const ledger2025 = (): InMemoryLedgerEntry[] => [
  entry('2025-01-02', [
    ['1041', 10000, 0],
    ['501', 0, 10000],
  ]),
  entry('2025-03-10', [
    ['1212', 1180, 0],
    ['701', 0, 1000],
    ['40111', 0, 180],
  ]),
  entry('2025-03-20', [
    ['1041', 1180, 0],
    ['1212', 0, 1180],
  ]),
  entry('2025-06-30', [
    ['621', 300, 0],
    ['1041', 0, 300],
  ]),
  entry('2025-12-15', [
    ['621', 100, 0],
    ['1041', 0, 100],
  ]),
];

const annualClose2025 = (): InMemoryLedgerEntry[] => [
  // Asiento de destino (9x / 79): no participa en los estados.
  entry(
    '2025-12-31',
    [
      ['941', 400, 0],
      ['791', 0, 400],
    ],
    { entryKind: 'DESTINO' },
  ),
  entry(
    '2025-12-31',
    [
      ['701', 1000, 0],
      ['621', 0, 400],
      ['591', 0, 600],
    ],
    { entryKind: 'CIERRE' },
  ),
  entry(
    '2025-12-31',
    [
      ['501', 10000, 0],
      ['40111', 180, 0],
      ['591', 600, 0],
      ['1041', 0, 10780],
    ],
    { entryKind: 'CIERRE' },
  ),
  entry(
    '2026-01-01',
    [
      ['1041', 10780, 0],
      ['501', 0, 10000],
      ['40111', 0, 180],
      ['591', 0, 600],
    ],
    { entryKind: 'APERTURA' },
  ),
];

const ledger2026 = (): InMemoryLedgerEntry[] => [
  entry('2026-01-02', [
    ['1011', 500, 0],
    ['1041', 0, 500],
  ]),
  entry('2026-01-15', [
    ['601', 500, 0],
    ['40111', 90, 0],
    ['421', 0, 590],
  ]),
  entry('2026-01-15', [
    ['201', 500, 0],
    ['611', 0, 500],
  ]),
  entry('2026-02-05', [
    ['1212', 2360, 0],
    ['701', 0, 2000],
    ['40111', 0, 360],
  ]),
  entry('2026-02-05', [
    ['691', 300, 0],
    ['201', 0, 300],
  ]),
  entry('2026-02-10', [
    ['3361', 1200, 0],
    ['1041', 0, 1200],
  ]),
  // Venta errónea revertida: el original queda REVERSED y su espejo POSTED.
  entry(
    '2026-02-12',
    [
      ['1212', 118, 0],
      ['701', 0, 100],
      ['40111', 0, 18],
    ],
    { id: 'WRONG', status: 'REVERSED' },
  ),
  entry(
    '2026-02-12',
    [
      ['701', 100, 0],
      ['40111', 18, 0],
      ['1212', 0, 118],
    ],
    { entryKind: 'REVERSION', reversalOfId: 'WRONG' },
  ),
  // Borrador: nunca cuenta.
  entry(
    '2026-02-15',
    [
      ['1041', 999, 0],
      ['701', 0, 999],
    ],
    { status: 'DRAFT' },
  ),
  entry('2026-02-20', [
    ['1041', 3000, 0],
    ['451', 0, 3000],
  ]),
  entry('2026-02-25', [
    ['673', 50, 0],
    ['1041', 0, 50],
  ]),
  {
    ...entry('2026-02-26', [
      ['636', 200, 0],
      ['40111', 36, 0],
      ['1011', 0, 236],
    ]),
  },
  entry('2026-02-27', [
    ['421', 590, 0],
    ['1041', 0, 590],
  ]),
  entry('2026-02-28', [
    ['1041', 1000, 0],
    ['1212', 0, 1000],
  ]),
  entry('2026-02-28', [
    ['681', 20, 0],
    ['3936', 0, 20],
  ]),
  entry('2026-02-28', [
    ['881', 100, 0],
    ['40171', 0, 100],
  ]),
];

function engineFor(withAnnualClose: boolean) {
  const entries = [
    ...ledger2025(),
    ...(withAnnualClose ? annualClose2025() : []),
    ...ledger2026(),
  ];
  // El servicio del 26/02 lleva centro de costo (reporte analítico).
  const service = entries.find(
    (e) => e.date === '2026-02-26' && e.lines[0].accountId === '636',
  )!;
  service.lines[0].costCenterId = 'VTA';
  return new ContabilidadStatementsEngine(
    new InMemoryLedgerReader(ACCOUNTS, entries),
  );
}

const line = (
  lines: { accountCode: string; accountName: string; amount: string }[],
  name: string,
) => lines.find((l) => l.accountName === name)?.amount;

describe('Estados financieros — libro de referencia', () => {
  describe('Estado de resultados', () => {
    it('par revertido se anula (no se resta dos veces) y el borrador no cuenta', async () => {
      const is = await engineFor(true).incomeSnapshot(
        '2026-02-01',
        '2026-02-28',
        'NATURALEZA',
      );
      expect(is.rows.get('VENTAS_NETAS')!.amount).toBe(2000);
      expect(is.netIncome).toBe(1330);
    });

    it('formato por naturaleza con subtotales SMV', async () => {
      const engine = engineFor(true);
      const merged = ContabilidadStatementsEngine.mergeIncome(
        'NATURALEZA',
        await engine.incomeSnapshot('2026-02-01', '2026-02-28', 'NATURALEZA'),
        await engine.incomeSnapshot('2026-01-01', '2026-01-31', 'NATURALEZA'),
      );
      const rows = Object.fromEntries(
        merged.rows.map((r) => [r.key, [r.amount, r.priorAmount]]),
      );
      expect(rows).toEqual({
        VENTAS_NETAS: ['2000.00', '0.00'],
        COSTO_VENTAS: ['-300.00', '0.00'],
        UTILIDAD_BRUTA: ['1700.00', '0.00'],
        GASTOS_PERSONAL: ['0.00', '0.00'],
        SERVICIOS_TERCEROS: ['-200.00', '0.00'],
        TRIBUTOS: ['0.00', '0.00'],
        OTROS_GASTOS_GESTION: ['0.00', '0.00'],
        VALUACION_DETERIORO: ['-20.00', '0.00'],
        OTROS_INGRESOS_GESTION: ['0.00', '0.00'],
        GASTOS_OPERATIVOS: ['-220.00', '0.00'],
        UTILIDAD_OPERATIVA: ['1480.00', '0.00'],
        INGRESOS_FINANCIEROS: ['0.00', '0.00'],
        GASTOS_FINANCIEROS: ['-50.00', '0.00'],
        DIFERENCIA_CAMBIO: ['0.00', '0.00'],
        OTROS_INGRESOS_GASTOS: ['0.00', '0.00'],
        OTROS_TOTAL: ['-50.00', '0.00'],
        RESULTADO_ANTES_IMPUESTOS: ['1430.00', '0.00'],
        IMPUESTO_RENTA: ['-100.00', '0.00'],
        RESULTADO_NETO: ['1330.00', '0.00'],
      });
      // Enero: compra (601) e ingreso a almacén (611) se compensan en el costo.
      const cost = merged.rows.find((r) => r.key === 'COSTO_VENTAS')!;
      expect(
        cost.accounts.map((a) => [a.accountCode, a.amount, a.priorAmount]),
      ).toEqual([
        ['601', '0.00', '-500.00'],
        ['611', '0.00', '500.00'],
        ['691', '-300.00', '0.00'],
      ]);
      expect(merged.income.total).toBe('2000.00');
      expect(merged.expenses.total).toBe('670.00');
    });

    it('formato por función usa el destino 9x de la cuenta de gasto', async () => {
      const is = await engineFor(true).incomeSnapshot(
        '2026-02-01',
        '2026-02-28',
        'FUNCION',
      );
      expect(is.rows.get('GASTOS_VENTA')!.amount).toBe(-200);
      expect(is.rows.get('GASTOS_ADMINISTRACION')!.amount).toBe(-20);
      expect(is.rows.get('GASTOS_OPERATIVOS')!.amount).toBe(-220);
      expect(is.rows.get('RESULTADO_NETO')!.amount).toBe(1330);
    });

    it('diciembre excluye los asientos de CIERRE: muestra el resultado del mes y del año', async () => {
      const engine = engineFor(true);
      const dec = await engine.incomeSnapshot(
        '2025-12-01',
        '2025-12-31',
        'NATURALEZA',
      );
      const year = await engine.incomeSnapshot(
        '2025-01-01',
        '2025-12-31',
        'NATURALEZA',
      );
      expect(dec.netIncome).toBe(-100);
      expect(year.netIncome).toBe(600);
      expect(year.rows.get('VENTAS_NETAS')!.amount).toBe(1000);
    });

    it('la cuenta 79 y el elemento 9 no participan', async () => {
      const year = await engineFor(true).incomeSnapshot(
        '2025-01-01',
        '2025-12-31',
        'NATURALEZA',
      );
      const accounts = [...year.rows.values()].flatMap((r) => [
        ...r.accounts.keys(),
      ]);
      expect(accounts).not.toContain('791');
      expect(accounts).not.toContain('941');
    });
  });

  describe('Estado de situación financiera', () => {
    it('Activo = Pasivo + Patrimonio con resultados acumulados tras el cierre anual (sin duplicar la apertura)', async () => {
      const s = await engineFor(true).balanceSnapshot('2026-02-28');
      const merged = ContabilidadStatementsEngine.mergeBalance(s, null);
      expect(s.assets).toBe(15444);
      expect(s.currentAssets).toBe(14264);
      expect(s.nonCurrentAssets).toBe(1180);
      expect(s.liabilities).toBe(3514);
      expect(s.currentLiabilities).toBe(3514);
      expect(s.equity).toBe(11930);
      expect(s.assets).toBe(s.liabilities + s.equity);
      expect(s.currentYearResult).toBe(1330);
      expect(s.priorYearsUnclosed).toBe(0);
      expect(line(merged.equity.lines, 'Utilidades no distribuidas')).toBe(
        '600.00',
      );
      expect(line(merged.assets.lines, 'Cuentas corrientes operativas')).toBe(
        '12440.00',
      );
      expect(line(merged.assets.lines, 'Depreciación acumulada')).toBe(
        '-20.00',
      );
      expect(merged.equity.lines.map((l) => [l.accountName, l.amount])).toEqual(
        [
          ['Capital', '10000.00'],
          ['Utilidades no distribuidas', '600.00'],
          ['Resultado del ejercicio', '1330.00'],
        ],
      );
    });

    it('sin cierre anual presenta «Resultados acumulados de ejercicios anteriores» y cuadra igual', async () => {
      const s = await engineFor(false).balanceSnapshot('2026-02-28');
      const merged = ContabilidadStatementsEngine.mergeBalance(s, null);
      expect(s.priorYearsUnclosed).toBe(600);
      expect(s.assets).toBe(15444);
      expect(s.liabilities + s.equity).toBe(15444);
      expect(merged.equity.lines.map((l) => [l.accountName, l.amount])).toEqual(
        [
          ['Capital', '10000.00'],
          ['Resultados acumulados de ejercicios anteriores', '600.00'],
          ['Resultado del ejercicio', '1330.00'],
        ],
      );
    });

    it('al 31/12 (antes del cierre) muestra el resultado del año y cuadra', async () => {
      const s = await engineFor(true).balanceSnapshot('2025-12-31');
      expect(s.assets).toBe(10780);
      expect(s.liabilities).toBe(180);
      expect(s.equity).toBe(10600);
      expect(s.currentYearResult).toBe(600);
    });

    it('comparativo con el periodo anterior', async () => {
      const engine = engineFor(true);
      const merged = ContabilidadStatementsEngine.mergeBalance(
        await engine.balanceSnapshot('2026-02-28'),
        await engine.balanceSnapshot('2026-01-31'),
      );
      expect(merged.assets.total).toBe('15444.00');
      expect(merged.assets.priorTotal).toBe('11280.00');
      expect(merged.liabilities.current.priorTotal).toBe('680.00');
      const receivable = merged.assets.lines.find(
        (l) => l.accountCode === '1212',
      )!;
      expect([receivable.amount, receivable.priorAmount]).toEqual([
        '1360.00',
        '0.00',
      ]);
    });
  });

  describe('Flujo de efectivo (NIC 7)', () => {
    const lines = (
      snap: Awaited<
        ReturnType<ContabilidadStatementsEngine['cashFlowSnapshot']>
      >,
    ) =>
      Object.fromEntries(
        [...snap.lines.values()].map((l) => [l.group.key, l.amount]),
      );

    it('método indirecto concilia con la variación de la clase 10', async () => {
      const cf = await engineFor(true).cashFlowSnapshot(
        '2026-02-01',
        '2026-02-28',
        'INDIRECT',
      );
      expect(cf.openingCash).toBe(10780);
      expect(cf.closingCash).toBe(12704);
      expect(cf.net).toBe(1924);
      expect(cf.net).toBe(cf.closingCash - cf.openingCash);
      expect(cf.totals).toEqual({
        OPERATING: 124,
        INVESTING: -1200,
        FINANCING: 3000,
      });
      expect(lines(cf)).toEqual({
        net_income: 1330,
        non_cash_68: 20,
        contra_other: 0,
        receivables: -1360,
        inventories: 300,
        taxes: 424,
        payables: -590,
        ppe: -1200,
        loans: 3000,
      });
    });

    it('método directo clasifica las líneas de caja por contrapartida y concilia', async () => {
      const cf = await engineFor(true).cashFlowSnapshot(
        '2026-02-01',
        '2026-02-28',
        'DIRECT',
      );
      expect(cf.net).toBe(1924);
      expect(cf.totals).toEqual({
        OPERATING: 124,
        INVESTING: -1200,
        FINANCING: 3000,
      });
      expect(lines(cf)).toEqual({
        collections: 1000,
        suppliers: -790,
        taxes: -36,
        other_operating: -50,
        ppe: -1200,
        loans: 3000,
      });
    });

    it('enero: la apertura no se cuenta como entrada de efectivo', async () => {
      const engine = engineFor(true);
      for (const method of ['INDIRECT', 'DIRECT'] as const) {
        const cf = await engine.cashFlowSnapshot(
          '2026-01-01',
          '2026-01-31',
          method,
        );
        expect(cf.openingCash).toBe(10780);
        expect(cf.closingCash).toBe(10780);
        expect(cf.net).toBe(0);
      }
    });

    it('secciones con comparativo', async () => {
      const engine = engineFor(true);
      const sections = ContabilidadStatementsEngine.mergeCashFlow(
        'INDIRECT',
        await engine.cashFlowSnapshot('2026-02-01', '2026-02-28', 'INDIRECT'),
        await engine.cashFlowSnapshot('2026-01-01', '2026-01-31', 'INDIRECT'),
      );
      expect(sections.map((s) => [s.activity, s.total, s.priorTotal])).toEqual([
        ['OPERATING', '124.00', '0.00'],
        ['INVESTING', '-1200.00', '0.00'],
        ['FINANCING', '3000.00', '0.00'],
      ]);
      expect(sections[0].lines[0]).toEqual({
        key: 'net_income',
        label: 'Resultado del ejercicio',
        amount: '1330.00',
        priorAmount: '0.00',
      });
    });
  });

  describe('Ratios', () => {
    it('fórmulas con valores exactos y periodo anterior', async () => {
      const engine = engineFor(true);
      const current = await engine.ratioInput('2026-02-01', '2026-02-28');
      const prior = await engine.ratioInput('2026-01-01', '2026-01-31');
      expect(current).toEqual({
        days: 28,
        netSales: 2000,
        costOfSales: 300,
        grossProfit: 1700,
        operatingIncome: 1480,
        netIncome: 1330,
        currentAssets: 14264,
        currentLiabilities: 3514,
        inventories: 200,
        prepaid: 0,
        totalAssets: 15444,
        totalLiabilities: 3514,
        equity: 11930,
        receivablesOpen: 0,
        receivablesClose: 1360,
        payablesOpen: 590,
        payablesClose: 0,
        inventoriesOpen: 500,
        inventoriesClose: 200,
      });
      const ratios = Object.fromEntries(
        computeFinancialRatios(current, prior).map((r) => [
          r.key,
          [r.value, r.priorValue],
        ]),
      );
      expect(ratios).toEqual({
        current_ratio: ['4.06', '16.59'],
        quick_ratio: ['4.00', '15.85'],
        debt_ratio: ['22.75', '6.03'],
        debt_to_equity: ['0.29', '0.06'],
        receivables_turnover: ['2.94', null],
        receivables_days: ['10', null],
        payables_turnover: ['0.00', '1.69'],
        payables_days: [null, '18'],
        inventory_turnover: ['0.86', '0.00'],
        inventory_days: ['33', null],
        gross_margin: ['85.00', null],
        operating_margin: ['74.00', null],
        net_margin: ['66.50', null],
        roa: ['8.61', '0.00'],
        roe: ['11.15', '0.00'],
      });
    });
  });

  describe('Balance de comprobación', () => {
    it('sumas iguales sin filtro; con centro de costo solo trae sus líneas', async () => {
      const engine = engineFor(true);
      const tb = await engine.trialBalance('2026-02-01', '2026-02-28');
      expect(tb.totalDebit).toBe(tb.totalCredit);
      const bank = tb.lines.find((l) => l.accountCode === '1041')!;
      expect([bank.openingBalance, bank.balance]).toEqual([
        '10280.00',
        '12440.00',
      ]);
      const analytical = await engine.trialBalance(
        '2026-02-01',
        '2026-02-28',
        'VTA',
      );
      expect(
        analytical.lines.map((l) => [l.accountCode, l.totalDebit]),
      ).toEqual([['636', '200.00']]);
      expect([analytical.totalDebit, analytical.totalCredit]).toEqual([
        '200.00',
        '0.00',
      ]);
    });
  });
});
