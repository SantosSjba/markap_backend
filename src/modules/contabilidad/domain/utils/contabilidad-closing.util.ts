import {
  CONTABILIDAD_ACCOUNTS,
  CONTABILIDAD_ANNUAL_CLOSING_ROUTE,
  CONTABILIDAD_INTERMEDIATE_CHAIN,
  CONTABILIDAD_RESULT_DIRECT_PREFIXES,
} from '../constants/contabilidad-pcge-accounts';
import { CONTABILIDAD_ACCOUNT_TYPES } from '../constants/contabilidad-pcge.defaults';
import { roundPenAmount } from './contabilidad-journal-amounts';

// ---------------------------------------------------------------------------
// Orden de cierre y reapertura
// ---------------------------------------------------------------------------

export interface ClosingPeriodState {
  id: string;
  year: number;
  month: number;
  status: string;
  /** Asientos (borrador o contabilizados) registrados en el periodo. */
  entryCount: number;
}

/** Monto en soles para mensajes: separador de miles y 2 decimales («S/ 3,161.80»). */
export function formatClosingAmount(value: number): string {
  const rounded = roundPenAmount(value) + 0;
  const sign = rounded < 0 ? '-' : '';
  const [int, dec] = Math.abs(rounded).toFixed(2).split('.');
  return `S/ ${sign}${int.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${dec}`;
}

/** «1 asiento» / «3 asientos». */
export function pluralize(count: number, singular: string, plural: string) {
  return `${count} ${count === 1 ? singular : plural}`;
}

const periodKey = (p: { year: number; month: number }) =>
  p.year * 100 + p.month;

/**
 * Cierre en orden: los periodos anteriores con asientos deben estar cerrados
 * (bloquean); los anteriores abiertos y vacíos se cierran junto con este.
 * Si hay bloqueo no se cierra nada: `autoClose` queda vacío (lo que se cerraría
 * realmente) y `emptyEarlier` conserva los vacíos que se cerrarán cuando se levante.
 */
export function sequentialClosingCheck(
  periods: readonly ClosingPeriodState[],
  target: { year: number; month: number },
): {
  blocking: ClosingPeriodState[];
  autoClose: ClosingPeriodState[];
  emptyEarlier: ClosingPeriodState[];
} {
  const earlierOpen = periods
    .filter((p) => periodKey(p) < periodKey(target) && p.status !== 'CLOSED')
    .sort((a, b) => periodKey(a) - periodKey(b));
  const blocking = earlierOpen.filter((p) => p.entryCount > 0);
  const emptyEarlier = earlierOpen.filter((p) => p.entryCount === 0);
  return {
    blocking,
    autoClose: blocking.length ? [] : emptyEarlier,
    emptyEarlier,
  };
}

/** Reapertura en orden: no debe haber periodos posteriores cerrados. */
export function laterClosedPeriods(
  periods: readonly ClosingPeriodState[],
  target: { year: number; month: number },
): ClosingPeriodState[] {
  return periods
    .filter((p) => periodKey(p) > periodKey(target) && p.status === 'CLOSED')
    .sort((a, b) => periodKey(a) - periodKey(b));
}

// ---------------------------------------------------------------------------
// Cierre anual
// ---------------------------------------------------------------------------

/** Saldo con signo deudor (debe − haber) de una cuenta. */
export interface ClosingAccountBalance {
  code: string;
  accountType: string;
  balance: number;
  /** Cuenta 9x de destino configurada para una cuenta de gasto 6x. */
  analyticalDestinationCode?: string | null;
}

export interface ClosingPlanLine {
  accountCode: string;
  debit: number;
  credit: number;
  description: string;
}

export type ClosingPlanEntryKind = 'DESTINO' | 'CIERRE' | 'APERTURA';

export interface ClosingPlanEntry {
  kind: ClosingPlanEntryKind;
  step:
    | 'DESTINO'
    | 'CANCELACION_ANALITICA'
    | 'CUENTAS_DE_GESTION'
    | 'DETERMINACION_RESULTADO'
    | 'RESULTADO_ACUMULADO'
    | 'CIERRE_BALANCE'
    | 'APERTURA';
  description: string;
  lines: ClosingPlanLine[];
}

export interface AnnualClosingPlan {
  year: number;
  /** Utilidad (> 0) o pérdida (< 0) del ejercicio. */
  netIncome: number;
  entries: ClosingPlanEntry[];
}

const EPS = 0.005;

function signedLine(
  accountCode: string,
  amount: number,
  description: string,
): ClosingPlanLine | null {
  const value = roundPenAmount(amount);
  if (Math.abs(value) < EPS) return null;
  return value > 0
    ? { accountCode, debit: value, credit: 0, description }
    : { accountCode, debit: 0, credit: -value, description };
}

class RunningBalances {
  private readonly map = new Map<string, number>();
  constructor(balances: readonly ClosingAccountBalance[]) {
    for (const b of balances) this.add(b.code, b.balance);
  }
  get(code: string): number {
    return roundPenAmount(this.map.get(code) ?? 0);
  }
  add(code: string, amount: number) {
    this.map.set(code, roundPenAmount((this.map.get(code) ?? 0) + amount));
  }
  apply(lines: readonly ClosingPlanLine[]) {
    for (const l of lines) this.add(l.accountCode, l.debit - l.credit);
  }
}

function assertBalanced(entry: ClosingPlanEntry) {
  const debit = roundPenAmount(entry.lines.reduce((s, l) => s + l.debit, 0));
  const credit = roundPenAmount(entry.lines.reduce((s, l) => s + l.credit, 0));
  if (Math.abs(debit - credit) >= EPS) {
    throw new Error(
      `El asiento «${entry.description}» no cuadra (debe ${debit.toFixed(2)} ≠ haber ${credit.toFixed(2)}).`,
    );
  }
}

function pushEntry(
  entries: ClosingPlanEntry[],
  running: RunningBalances,
  entry: ClosingPlanEntry,
) {
  if (!entry.lines.length) return;
  assertBalanced(entry);
  running.apply(entry.lines);
  entries.push(entry);
}

const isResultManagementAccount = (code: string, type: string) =>
  (code.startsWith('6') || (code.startsWith('7') && !code.startsWith('79'))) &&
  (type === CONTABILIDAD_ACCOUNT_TYPES.EXPENSE ||
    type === CONTABILIDAD_ACCOUNT_TYPES.INCOME);

const isBalanceSheetType = (type: string) =>
  type === CONTABILIDAD_ACCOUNT_TYPES.ASSET ||
  type === CONTABILIDAD_ACCOUNT_TYPES.LIABILITY ||
  type === CONTABILIDAD_ACCOUNT_TYPES.EQUITY;

/**
 * Plan del cierre anual (PCGE):
 * 1. Destino: gastos 6x con destino configurado → 9x / 79.
 * 2. Cancelación de la analítica: 79 contra 9x.
 * 3. Cuentas de gestión 6x/7x → saldos intermediarios 80–85.
 * 4. 80 → 82 → 83 → 84 → 85 y 85/87/88 → 89 (891 utilidad / 892 pérdida).
 * 5. 89 → 59 (591 utilidades no distribuidas / 592 pérdidas acumuladas).
 * 6. Cierre de las cuentas de balance (1–5) y 7. apertura en el año siguiente.
 *
 * `resultBalances` son los saldos del ejercicio (elementos 6–9);
 * `balanceSheetBalances` los saldos acumulados de los elementos 1–5 al cierre.
 */
export function computeAnnualClosingPlan(input: {
  year: number;
  resultBalances: readonly ClosingAccountBalance[];
  balanceSheetBalances: readonly ClosingAccountBalance[];
}): AnnualClosingPlan {
  const { year } = input;
  const entries: ClosingPlanEntry[] = [];
  const running = new RunningBalances([
    ...input.resultBalances,
    ...input.balanceSheetBalances,
  ]);
  const typeByCode = new Map<string, string>();
  for (const b of [...input.resultBalances, ...input.balanceSheetBalances])
    typeByCode.set(b.code, b.accountType);

  // 1. Destino
  const destinoByTarget = new Map<string, number>();
  for (const b of input.resultBalances) {
    if (!b.code.startsWith('6') || !b.analyticalDestinationCode) continue;
    const bal = running.get(b.code);
    if (Math.abs(bal) < EPS) continue;
    destinoByTarget.set(
      b.analyticalDestinationCode,
      roundPenAmount(
        (destinoByTarget.get(b.analyticalDestinationCode) ?? 0) + bal,
      ),
    );
  }
  const destinoLines: ClosingPlanLine[] = [];
  let destinoTotal = 0;
  for (const [code, amount] of [...destinoByTarget].sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    const line = signedLine(code, amount, 'Destino de gastos por función');
    if (line) {
      destinoLines.push(line);
      destinoTotal += amount;
    }
  }
  const destinoCounter = signedLine(
    CONTABILIDAD_ACCOUNTS.ANALYTICAL_CHARGES,
    -destinoTotal,
    'Cargas imputables a cuentas de costos y gastos',
  );
  if (destinoCounter) destinoLines.push(destinoCounter);
  pushEntry(entries, running, {
    kind: 'DESTINO',
    step: 'DESTINO',
    description: `Asiento de destino del ejercicio ${year}`,
    lines: destinoLines,
  });
  for (const code of destinoByTarget.keys())
    if (!typeByCode.has(code))
      typeByCode.set(code, CONTABILIDAD_ACCOUNT_TYPES.ANALYTICAL);
  if (!typeByCode.has(CONTABILIDAD_ACCOUNTS.ANALYTICAL_CHARGES))
    typeByCode.set(
      CONTABILIDAD_ACCOUNTS.ANALYTICAL_CHARGES,
      CONTABILIDAD_ACCOUNT_TYPES.ANALYTICAL,
    );

  // 2. Cancelación de la analítica (9x contra 79)
  const analyticalLines: ClosingPlanLine[] = [];
  const analyticalCodes = [...typeByCode]
    .filter(([, type]) => type === CONTABILIDAD_ACCOUNT_TYPES.ANALYTICAL)
    .map(([code]) => code)
    .sort();
  for (const code of analyticalCodes) {
    const line = signedLine(
      code,
      -running.get(code),
      'Cancelación de analítica',
    );
    if (line) analyticalLines.push(line);
  }
  if (analyticalLines.length) {
    const debit = roundPenAmount(
      analyticalLines.reduce((s, l) => s + l.debit, 0),
    );
    const credit = roundPenAmount(
      analyticalLines.reduce((s, l) => s + l.credit, 0),
    );
    if (Math.abs(debit - credit) >= EPS) {
      throw new Error(
        `Las cuentas analíticas (elemento 9) no cuadran con la cuenta 79: diferencia ${Math.abs(debit - credit).toFixed(2)}.`,
      );
    }
  }
  pushEntry(entries, running, {
    kind: 'CIERRE',
    step: 'CANCELACION_ANALITICA',
    description: `Cancelación de cuentas analíticas ${year}`,
    lines: analyticalLines,
  });

  // 3. Cuentas de gestión → saldos intermediarios
  const managementLines: ClosingPlanLine[] = [];
  const toIntermediate = new Map<string, number>();
  const managementCodes = [...typeByCode]
    .filter(([code, type]) => isResultManagementAccount(code, type))
    .map(([code]) => code)
    .sort();
  for (const code of managementCodes) {
    const bal = running.get(code);
    const line = signedLine(code, -bal, 'Cancelación de cuenta de gestión');
    if (!line) continue;
    managementLines.push(line);
    const target =
      CONTABILIDAD_ANNUAL_CLOSING_ROUTE[code.slice(0, 2)] ??
      CONTABILIDAD_INTERMEDIATE_CHAIN[
        CONTABILIDAD_INTERMEDIATE_CHAIN.length - 1
      ][1];
    toIntermediate.set(
      target,
      roundPenAmount((toIntermediate.get(target) ?? 0) + bal),
    );
  }
  for (const [code, amount] of [...toIntermediate].sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    const line = signedLine(code, amount, 'Saldo intermediario de gestión');
    if (line) managementLines.push(line);
  }
  pushEntry(entries, running, {
    kind: 'CIERRE',
    step: 'CUENTAS_DE_GESTION',
    description: `Cancelación de cuentas de gestión ${year}`,
    lines: managementLines,
  });

  // 4. Saldos intermediarios → 89
  const resultLines: ClosingPlanLine[] = [];
  const chainBalances = new RunningBalances([]);
  const current = (code: string) => running.get(code) + chainBalances.get(code);
  for (const [from, to] of CONTABILIDAD_INTERMEDIATE_CHAIN) {
    const bal = current(from);
    if (Math.abs(bal) < EPS) continue;
    const cancel = signedLine(from, -bal, `Traslado del saldo de ${from}`);
    const carry = signedLine(to, bal, `Saldo recibido de ${from}`);
    if (cancel && carry) {
      resultLines.push(cancel, carry);
      chainBalances.apply([cancel, carry]);
    }
  }
  let resultBalance = 0;
  const directCodes = [...new Set([...typeByCode.keys(), '851'])]
    .filter((code) =>
      CONTABILIDAD_RESULT_DIRECT_PREFIXES.some((p) => code.startsWith(p)),
    )
    .sort();
  for (const code of directCodes) {
    const bal = current(code);
    const line = signedLine(
      code,
      -bal,
      'Traslado a determinación del resultado',
    );
    if (!line) continue;
    resultLines.push(line);
    resultBalance = roundPenAmount(resultBalance + bal);
  }
  // Saldo deudor = pérdida (892); saldo acreedor = utilidad (891).
  const netIncome = roundPenAmount(-resultBalance) + 0;
  const resultLine =
    netIncome >= 0
      ? signedLine(
          CONTABILIDAD_ACCOUNTS.RESULT_PROFIT,
          resultBalance,
          'Utilidad del ejercicio',
        )
      : signedLine(
          CONTABILIDAD_ACCOUNTS.RESULT_LOSS,
          resultBalance,
          'Pérdida del ejercicio',
        );
  if (resultLine) resultLines.push(resultLine);
  pushEntry(entries, running, {
    kind: 'CIERRE',
    step: 'DETERMINACION_RESULTADO',
    description: `Determinación del resultado del ejercicio ${year}`,
    lines: resultLines,
  });

  // 5. 89 → 59
  const transferLines: ClosingPlanLine[] = [];
  if (netIncome >= EPS) {
    transferLines.push(
      {
        accountCode: CONTABILIDAD_ACCOUNTS.RESULT_PROFIT,
        debit: netIncome,
        credit: 0,
        description: 'Traslado de la utilidad',
      },
      {
        accountCode: CONTABILIDAD_ACCOUNTS.RETAINED_EARNINGS,
        debit: 0,
        credit: netIncome,
        description: 'Utilidades no distribuidas',
      },
    );
  } else if (netIncome <= -EPS) {
    transferLines.push(
      {
        accountCode: CONTABILIDAD_ACCOUNTS.ACCUMULATED_LOSSES,
        debit: -netIncome,
        credit: 0,
        description: 'Pérdidas acumuladas',
      },
      {
        accountCode: CONTABILIDAD_ACCOUNTS.RESULT_LOSS,
        debit: 0,
        credit: -netIncome,
        description: 'Traslado de la pérdida',
      },
    );
  }
  pushEntry(entries, running, {
    kind: 'CIERRE',
    step: 'RESULTADO_ACUMULADO',
    description: `Traslado del resultado ${year} a resultados acumulados`,
    lines: transferLines,
  });
  typeByCode.set(
    CONTABILIDAD_ACCOUNTS.RETAINED_EARNINGS,
    CONTABILIDAD_ACCOUNT_TYPES.EQUITY,
  );
  typeByCode.set(
    CONTABILIDAD_ACCOUNTS.ACCUMULATED_LOSSES,
    CONTABILIDAD_ACCOUNT_TYPES.EQUITY,
  );

  // 6. Cierre de cuentas de balance y 7. apertura
  const balanceCodes = [...typeByCode]
    .filter(([, type]) => isBalanceSheetType(type))
    .map(([code]) => code)
    .sort();
  const closingLines: ClosingPlanLine[] = [];
  const openingLines: ClosingPlanLine[] = [];
  for (const code of balanceCodes) {
    const bal = running.get(code);
    const close = signedLine(code, -bal, 'Cierre de saldo');
    const open = signedLine(code, bal, 'Saldo inicial');
    if (close && open) {
      closingLines.push(close);
      openingLines.push(open);
    }
  }
  const closingDebit = roundPenAmount(
    closingLines.reduce((s, l) => s + l.debit, 0),
  );
  const closingCredit = roundPenAmount(
    closingLines.reduce((s, l) => s + l.credit, 0),
  );
  if (Math.abs(closingDebit - closingCredit) >= EPS) {
    throw new Error(
      `Las cuentas de balance no cuadran al cierre (diferencia ${Math.abs(closingDebit - closingCredit).toFixed(2)}). Verifique que el ejercicio anterior esté cerrado y que no queden saldos en cuentas de resultado.`,
    );
  }
  pushEntry(entries, running, {
    kind: 'CIERRE',
    step: 'CIERRE_BALANCE',
    description: `Cierre de cuentas de balance ${year}`,
    lines: closingLines,
  });
  if (openingLines.length) {
    assertBalanced({
      kind: 'APERTURA',
      step: 'APERTURA',
      description: '',
      lines: openingLines,
    });
    entries.push({
      kind: 'APERTURA',
      step: 'APERTURA',
      description: `Asiento de apertura del ejercicio ${year + 1}`,
      lines: openingLines,
    });
  }

  return { year, netIncome, entries };
}
