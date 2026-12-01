import { periodWindow } from './contabilidad-report-period.util';
import { buildMonthlyResultSeries } from './contabilidad-monthly-series.util';
import {
  ContabilidadStatementsEngine,
  InMemoryLedgerReader,
  type InMemoryLedgerEntry,
  type LedgerAccount,
} from './contabilidad-statements-engine';

const acc = (code: string, accountType: string): LedgerAccount => ({
  id: code,
  code,
  name: code,
  accountType,
  level: code.length - 1,
  analyticalDestinationCode: null,
});

const ACCOUNTS = [
  acc('1041', 'ASSET'),
  acc('1212', 'ASSET'),
  acc('40111', 'LIABILITY'),
  acc('621', 'EXPENSE'),
  acc('636', 'EXPENSE'),
  acc('701', 'INCOME'),
  acc('759', 'INCOME'),
];

let seq = 0;
const entry = (
  date: string,
  lines: [string, number, number][],
): InMemoryLedgerEntry => ({
  id: `E${++seq}`,
  date,
  status: 'POSTED',
  entryKind: 'NORMAL',
  lines: lines.map(([accountId, debit, credit]) => ({
    accountId,
    debit,
    credit,
  })),
});

describe('buildMonthlyResultSeries', () => {
  it('suma ingresos, gastos, ventas netas y resultado por mes y en el año', async () => {
    const engine = new ContabilidadStatementsEngine(
      new InMemoryLedgerReader(ACCOUNTS, [
        entry('2026-01-10', [
          ['1212', 1180, 0],
          ['701', 0, 1000],
          ['40111', 0, 180],
        ]),
        entry('2026-01-31', [
          ['621', 300.25, 0],
          ['1041', 0, 300.25],
        ]),
        entry('2026-03-05', [
          ['1041', 50.1, 0],
          ['759', 0, 50.1],
        ]),
        entry('2026-03-20', [
          ['636', 120, 0],
          ['1041', 0, 120],
        ]),
      ]),
    );
    const months = await Promise.all(
      Array.from({ length: 12 }, async (_, i) => {
        const w = periodWindow(2026, i + 1);
        return {
          month: i + 1,
          dateFrom: w.dateFrom,
          dateTo: w.dateTo,
          snapshot: await engine.incomeSnapshot(
            w.dateFrom,
            w.dateTo,
            'NATURALEZA',
          ),
        };
      }),
    );

    const series = buildMonthlyResultSeries(2026, months);

    expect(series.months).toHaveLength(12);
    expect(series.months[0]).toEqual({
      month: 1,
      label: 'Enero 2026',
      dateFrom: '2026-01-01',
      dateTo: '2026-01-31',
      income: '1000.00',
      expenses: '300.25',
      netSales: '1000.00',
      result: '699.75',
    });
    expect(series.months[1]).toMatchObject({
      income: '0.00',
      expenses: '0.00',
      result: '0.00',
    });
    expect(series.months[2]).toMatchObject({
      income: '50.10',
      expenses: '120.00',
      netSales: '0.00',
      result: '-69.90',
    });
    expect(series.totals).toEqual({
      income: '1050.10',
      expenses: '420.25',
      netSales: '1000.00',
      result: '629.85',
    });
  });
});
