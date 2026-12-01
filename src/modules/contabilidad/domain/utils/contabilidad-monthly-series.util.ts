import { contabilidadPeriodLabel } from '../constants/contabilidad-period.defaults';
import {
  formatPenAmount,
  roundPenAmount,
} from './contabilidad-journal-amounts';
import type { IncomeSnapshot } from './contabilidad-statements-engine';

export interface MonthlyResultRowDto {
  month: number;
  label: string;
  dateFrom: string;
  dateTo: string;
  /** Ingresos (elemento 7 sin 79), positivo. */
  income: string;
  /** Gastos y costos (6, 87, 88…), positivo. */
  expenses: string;
  /** Ventas netas (rubro VENTAS_NETAS del EERR por naturaleza). */
  netSales: string;
  /** Resultado = ingresos − gastos. */
  result: string;
}

export interface MonthlyResultTotalsDto {
  income: string;
  expenses: string;
  netSales: string;
  result: string;
}

/** Totales de un EERR: ingresos, gastos (positivos), ventas netas y resultado. */
export function incomeSnapshotTotals(snapshot: IncomeSnapshot): {
  income: number;
  expenses: number;
  netSales: number;
  result: number;
} {
  let income = 0;
  for (const v of snapshot.income.values()) income += v.amount;
  let expenses = 0;
  for (const v of snapshot.expenses.values()) expenses += v.amount;
  return {
    income: roundPenAmount(income),
    expenses: roundPenAmount(expenses),
    netSales: roundPenAmount(snapshot.rows.get('VENTAS_NETAS')?.amount ?? 0),
    result: roundPenAmount(snapshot.netIncome),
  };
}

/** Arma la serie mensual (12 filas) y sus totales a partir de los EERR de cada mes. */
export function buildMonthlyResultSeries(
  year: number,
  months: {
    month: number;
    dateFrom: string;
    dateTo: string;
    snapshot: IncomeSnapshot;
  }[],
): { months: MonthlyResultRowDto[]; totals: MonthlyResultTotalsDto } {
  const acc = { income: 0, expenses: 0, netSales: 0, result: 0 };
  const rows = [...months]
    .sort((a, b) => a.month - b.month)
    .map((m) => {
      const t = incomeSnapshotTotals(m.snapshot);
      acc.income += t.income;
      acc.expenses += t.expenses;
      acc.netSales += t.netSales;
      acc.result += t.result;
      return {
        month: m.month,
        label: contabilidadPeriodLabel(year, m.month),
        dateFrom: m.dateFrom,
        dateTo: m.dateTo,
        income: formatPenAmount(t.income),
        expenses: formatPenAmount(t.expenses),
        netSales: formatPenAmount(t.netSales),
        result: formatPenAmount(t.result),
      };
    });
  return {
    months: rows,
    totals: {
      income: formatPenAmount(roundPenAmount(acc.income)),
      expenses: formatPenAmount(roundPenAmount(acc.expenses)),
      netSales: formatPenAmount(roundPenAmount(acc.netSales)),
      result: formatPenAmount(roundPenAmount(acc.result)),
    },
  };
}
