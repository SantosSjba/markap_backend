/**
 * Motor de estados financieros (puro). Lee el libro mediante un LedgerReader
 * acotado a una entidad legal y construye balance, EERR, flujo de efectivo,
 * ratios y balance de comprobación.
 *
 * Reglas:
 * - Cuentan los asientos POSTED y REVERSED (el original reversado y su espejo
 *   se anulan); nunca solo POSTED.
 * - Se excluyen APERTURA, CIERRE y DESTINO (y sus reversiones): los saldos se
 *   acumulan desde el primer asiento de la entidad. El EERR de diciembre muestra
 *   el resultado del año y el balance no duplica la apertura.
 * - Resultados de ejercicios anteriores: si el ejercicio tiene cierre anual se
 *   presentan en 591/592 (como hizo el asiento de cierre); si no, en la línea
 *   «Resultados acumulados de ejercicios anteriores».
 */
import { accountBalanceFromTotals } from '../constants/contabilidad-financial.defaults';
import {
  balanceClassification,
  type BalanceClassification,
  CONTABILIDAD_CASH_FLOW_ACTIVITY_LABELS,
  CONTABILIDAD_CASH_FLOW_NON_CASH_CONTRA_PREFIXES,
  CONTABILIDAD_DIRECT_GROUP_BY_PREFIX,
  CONTABILIDAD_DIRECT_GROUPS,
  CONTABILIDAD_INCOME_STATEMENT_LAYOUT,
  CONTABILIDAD_INDIRECT_GROUP_BY_PREFIX,
  CONTABILIDAD_INDIRECT_GROUPS,
  CONTABILIDAD_RATIO_PREFIXES,
  CONTABILIDAD_STATEMENT_EXCLUDED_ENTRY_KINDS,
  type CashFlowActivity,
  type CashFlowGroup,
  type CashFlowMethod,
  incomeStatementRubro,
  type IncomeStatementFormat,
  type IncomeStatementRowKey,
  resolveByLongestPrefix,
} from '../constants/contabilidad-financial-statements.defaults';
import {
  CONTABILIDAD_JOURNAL_EFFECTIVE_STATUSES,
  CONTABILIDAD_JOURNAL_ENTRY_KIND,
  CONTABILIDAD_JOURNAL_STATUS,
} from '../constants/contabilidad-journal.defaults';
import { CONTABILIDAD_ACCOUNTS } from '../constants/contabilidad-pcge-accounts';
import {
  CONTABILIDAD_ACCOUNT_TYPE_LABELS,
  CONTABILIDAD_ACCOUNT_TYPES,
} from '../constants/contabilidad-pcge.defaults';
import type {
  BalanceSheetGroupDto,
  BalanceSheetSectionDto,
  CashFlowLineDto,
  CashFlowSectionDto,
  FinancialKeyBalancesDto,
  FinancialRatioDto,
  FinancialStatementLineDto,
  FinancialTrialBalanceDto,
  IncomeStatementAccountDto,
  IncomeStatementRowDto,
} from '../repositories/contabilidad-financial.repository';
import {
  formatPenAmount,
  roundPenAmount,
} from './contabilidad-journal-amounts';
import { daysInclusive, previousDay } from './contabilidad-report-period.util';

const EPS = 0.005;

// ---------------------------------------------------------------------------
// Puerto de lectura del libro
// ---------------------------------------------------------------------------

export interface LedgerAccount {
  id: string;
  code: string;
  name: string;
  accountType: string;
  level: number;
  analyticalDestinationCode?: string | null;
}

export interface AccountTotals {
  debit: number;
  credit: number;
}

export type LedgerTotals = Map<string, AccountTotals>;

export interface LedgerFilter {
  /** null = desde el primer asiento. */
  dateFrom: string | null;
  dateTo: string;
  costCenterId?: string | null;
}

export interface LedgerEntryLines {
  id: string;
  lines: { accountId: string; debit: number; credit: number }[];
}

/** Lectura del libro de UNA entidad con las reglas de los estados financieros. */
export interface LedgerReader {
  accounts(): Promise<LedgerAccount[]>;
  /** Sumas debe/haber por cuenta (solo asientos que cuentan en los estados). */
  totals(filter: LedgerFilter): Promise<LedgerTotals>;
  /** Asientos de la ventana que tienen alguna línea en las cuentas indicadas. */
  entriesTouching(
    filter: { dateFrom: string; dateTo: string },
    accountIds: readonly string[],
  ): Promise<LedgerEntryLines[]>;
  /** Ejercicios con cierre anual vigente (asiento CIERRE no revertido). */
  closedYears(): Promise<Set<number>>;
  /** Año del primer asiento que cuenta, o null si no hay asientos. */
  firstEntryYear(): Promise<number | null>;
}

/** ¿El asiento cuenta en los estados financieros? */
export function statementIncludesEntry(
  entry: { status: string; entryKind: string },
  reversalOf?: { entryKind: string } | null,
): boolean {
  if (!CONTABILIDAD_JOURNAL_EFFECTIVE_STATUSES.includes(entry.status))
    return false;
  if (CONTABILIDAD_STATEMENT_EXCLUDED_ENTRY_KINDS.includes(entry.entryKind))
    return false;
  if (
    reversalOf &&
    CONTABILIDAD_STATEMENT_EXCLUDED_ENTRY_KINDS.includes(reversalOf.entryKind)
  )
    return false;
  return true;
}

// ---------------------------------------------------------------------------
// Libro en memoria (pruebas y simulaciones)
// ---------------------------------------------------------------------------

export interface InMemoryLedgerEntry {
  id: string;
  date: string;
  status: string;
  entryKind: string;
  reversalOfId?: string | null;
  lines: {
    accountId: string;
    debit?: number;
    credit?: number;
    costCenterId?: string | null;
  }[];
}

export class InMemoryLedgerReader implements LedgerReader {
  private readonly byId: Map<string, InMemoryLedgerEntry>;

  constructor(
    private readonly accountList: LedgerAccount[],
    private readonly entries: InMemoryLedgerEntry[],
  ) {
    this.byId = new Map(entries.map((e) => [e.id, e]));
  }

  private included(e: InMemoryLedgerEntry): boolean {
    const original = e.reversalOfId ? this.byId.get(e.reversalOfId) : null;
    return statementIncludesEntry(e, original ?? null);
  }

  accounts() {
    return Promise.resolve(this.accountList);
  }

  totals(filter: LedgerFilter) {
    const map: LedgerTotals = new Map();
    for (const e of this.entries) {
      if (!this.included(e)) continue;
      if (filter.dateFrom && e.date < filter.dateFrom) continue;
      if (e.date > filter.dateTo) continue;
      for (const l of e.lines) {
        if (filter.costCenterId && l.costCenterId !== filter.costCenterId)
          continue;
        const t = map.get(l.accountId) ?? { debit: 0, credit: 0 };
        t.debit += l.debit ?? 0;
        t.credit += l.credit ?? 0;
        map.set(l.accountId, t);
      }
    }
    return Promise.resolve(map);
  }

  entriesTouching(
    filter: { dateFrom: string; dateTo: string },
    accountIds: readonly string[],
  ) {
    const ids = new Set(accountIds);
    return Promise.resolve(
      this.entries
        .filter(
          (e) =>
            this.included(e) &&
            e.date >= filter.dateFrom &&
            e.date <= filter.dateTo &&
            e.lines.some((l) => ids.has(l.accountId)),
        )
        .map((e) => ({
          id: e.id,
          lines: e.lines.map((l) => ({
            accountId: l.accountId,
            debit: l.debit ?? 0,
            credit: l.credit ?? 0,
          })),
        })),
    );
  }

  closedYears() {
    const years = new Set<number>();
    for (const e of this.entries) {
      if (
        e.entryKind === CONTABILIDAD_JOURNAL_ENTRY_KIND.CIERRE &&
        e.status === CONTABILIDAD_JOURNAL_STATUS.POSTED &&
        !e.reversalOfId
      ) {
        years.add(Number(e.date.slice(0, 4)));
      }
    }
    return Promise.resolve(years);
  }

  firstEntryYear() {
    let min: string | null = null;
    for (const e of this.entries) {
      if (!this.included(e)) continue;
      if (min == null || e.date < min) min = e.date;
    }
    return Promise.resolve(min ? Number(min.slice(0, 4)) : null);
  }
}

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------

const isBalanceSheetType = (type: string) =>
  type === CONTABILIDAD_ACCOUNT_TYPES.ASSET ||
  type === CONTABILIDAD_ACCOUNT_TYPES.LIABILITY ||
  type === CONTABILIDAD_ACCOUNT_TYPES.EQUITY;

/** Cuentas del EERR: ingresos y gastos (incluye 87/88), nunca la 79. */
export const isProfitAndLossAccount = (account: {
  code: string;
  accountType: string;
}) =>
  (account.accountType === CONTABILIDAD_ACCOUNT_TYPES.INCOME ||
    account.accountType === CONTABILIDAD_ACCOUNT_TYPES.EXPENSE) &&
  !account.code.startsWith('79');

const startsWithAny = (code: string, prefixes: readonly string[]) =>
  prefixes.some((p) => code.startsWith(p));

const isCashAccount = (a: { code: string; accountType: string }) =>
  a.accountType === CONTABILIDAD_ACCOUNT_TYPES.ASSET &&
  startsWithAny(a.code, CONTABILIDAD_RATIO_PREFIXES.CASH);

const fmt = (n: number) => formatPenAmount(n);
const fmtOrNull = (n: number | null | undefined) =>
  n == null ? null : formatPenAmount(n);
const nz = (n: number) => Math.abs(n) >= EPS;

function profitContribution(t: AccountTotals): number {
  return t.credit - t.debit;
}

// ---------------------------------------------------------------------------
// Instantáneas
// ---------------------------------------------------------------------------

export interface BalanceLine {
  key: string;
  accountId: string;
  accountCode: string;
  accountName: string;
  accountType: string;
  level: number;
  section: 'ASSET' | 'LIABILITY' | 'EQUITY';
  classification: BalanceClassification | null;
  amount: number;
  /** Orden de las líneas sintéticas de patrimonio (después de las cuentas). */
  order: number;
}

export interface BalanceSnapshot {
  asOf: string;
  lines: BalanceLine[];
  currentAssets: number;
  nonCurrentAssets: number;
  assets: number;
  currentLiabilities: number;
  nonCurrentLiabilities: number;
  liabilities: number;
  equity: number;
  currentYearResult: number;
  priorYearsUnclosed: number;
  /** Saldo deudor de las cuentas de activo con esos prefijos. */
  assetGroup(prefixes: readonly string[]): number;
  /** Saldo acreedor de las cuentas de pasivo con esos prefijos. */
  liabilityGroup(prefixes: readonly string[]): number;
}

export interface IncomeSnapshot {
  rows: Map<
    IncomeStatementRowKey,
    {
      amount: number;
      accounts: Map<string, { account: LedgerAccount; amount: number }>;
    }
  >;
  income: Map<string, { account: LedgerAccount; amount: number }>;
  expenses: Map<string, { account: LedgerAccount; amount: number }>;
  netIncome: number;
}

export interface CashFlowSnapshot {
  lines: Map<string, { group: CashFlowGroup; amount: number }>;
  totals: Record<CashFlowActivity, number>;
  net: number;
  openingCash: number;
  closingCash: number;
}

const INDIRECT_FIXED = {
  NET_INCOME: {
    key: 'net_income',
    label: 'Resultado del ejercicio',
    activity: 'OPERATING',
  },
  NON_CASH: {
    key: 'non_cash_68',
    label: 'Depreciación, amortización, provisiones y deterioro (68)',
    activity: 'OPERATING',
  },
  CONTRA_OTHER: {
    key: 'contra_other',
    label: 'Otros movimientos de cuentas valuadoras y provisiones',
    activity: 'OPERATING',
  },
  OTHER_ITEMS: {
    key: 'other_items',
    label: 'Otras partidas sin efecto en el efectivo',
    activity: 'OPERATING',
  },
} as const satisfies Record<string, CashFlowGroup>;

const INDIRECT_ORDER: CashFlowGroup[] = [
  INDIRECT_FIXED.NET_INCOME,
  INDIRECT_FIXED.NON_CASH,
  INDIRECT_FIXED.CONTRA_OTHER,
  ...Object.values(CONTABILIDAD_INDIRECT_GROUPS),
  INDIRECT_FIXED.OTHER_ITEMS,
];
const DIRECT_ORDER: CashFlowGroup[] = Object.values(CONTABILIDAD_DIRECT_GROUPS);

// ---------------------------------------------------------------------------
// Ratios (puros)
// ---------------------------------------------------------------------------

export interface RatioInput {
  /** Días de la ventana (para rotaciones). */
  days: number;
  netSales: number;
  /** Costo de ventas en valor absoluto. */
  costOfSales: number;
  grossProfit: number;
  operatingIncome: number;
  netIncome: number;
  currentAssets: number;
  currentLiabilities: number;
  inventories: number;
  prepaid: number;
  totalAssets: number;
  totalLiabilities: number;
  equity: number;
  receivablesOpen: number;
  receivablesClose: number;
  payablesOpen: number;
  payablesClose: number;
  inventoriesOpen: number;
  inventoriesClose: number;
}

interface RatioSpec {
  key: string;
  label: string;
  unit: FinancialRatioDto['unit'];
  description: string;
  formula: string;
  compute(i: RatioInput): number | null;
}

const div = (num: number, den: number): number | null =>
  den > EPS ? num / den : null;
const pct = (num: number, den: number): number | null => {
  const r = div(num, den);
  return r == null ? null : r * 100;
};
const avg = (a: number, b: number) => (a + b) / 2;
const purchases = (i: RatioInput) =>
  i.costOfSales + i.inventoriesClose - i.inventoriesOpen;

const RATIO_SPECS: RatioSpec[] = [
  {
    key: 'current_ratio',
    label: 'Liquidez corriente',
    unit: 'ratio',
    description: 'Soles de activo corriente por cada sol de pasivo corriente.',
    formula: 'Activo corriente / Pasivo corriente',
    compute: (i) => div(i.currentAssets, i.currentLiabilities),
  },
  {
    key: 'quick_ratio',
    label: 'Prueba ácida',
    unit: 'ratio',
    description:
      'Liquidez sin existencias ni gastos pagados por anticipado (los menos líquidos).',
    formula:
      '(Activo corriente − Existencias − Gastos pagados por anticipado) / Pasivo corriente',
    compute: (i) =>
      div(i.currentAssets - i.inventories - i.prepaid, i.currentLiabilities),
  },
  {
    key: 'debt_ratio',
    label: 'Endeudamiento',
    unit: 'percent',
    description: 'Parte del activo financiada con terceros.',
    formula: 'Pasivo total / Activo total × 100',
    compute: (i) => pct(i.totalLiabilities, i.totalAssets),
  },
  {
    key: 'debt_to_equity',
    label: 'Endeudamiento patrimonial',
    unit: 'ratio',
    description: 'Soles de deuda por cada sol de patrimonio.',
    formula: 'Pasivo total / Patrimonio',
    compute: (i) => div(i.totalLiabilities, i.equity),
  },
  {
    key: 'receivables_turnover',
    label: 'Rotación de cuentas por cobrar',
    unit: 'times',
    description: 'Veces que se cobra la cartera en el periodo.',
    formula: 'Ventas netas / Cuentas por cobrar promedio (12, 13)',
    compute: (i) => div(i.netSales, avg(i.receivablesOpen, i.receivablesClose)),
  },
  {
    key: 'receivables_days',
    label: 'Periodo promedio de cobro',
    unit: 'days',
    description: 'Días que tarda en cobrarse la cartera.',
    formula: 'Cuentas por cobrar promedio / Ventas netas × días del periodo',
    compute: (i) => {
      const r = div(avg(i.receivablesOpen, i.receivablesClose), i.netSales);
      return r == null ? null : r * i.days;
    },
  },
  {
    key: 'payables_turnover',
    label: 'Rotación de cuentas por pagar',
    unit: 'times',
    description: 'Veces que se paga a los proveedores en el periodo.',
    formula:
      'Compras (costo de ventas + existencias finales − iniciales) / Cuentas por pagar promedio (42, 43)',
    compute: (i) => div(purchases(i), avg(i.payablesOpen, i.payablesClose)),
  },
  {
    key: 'payables_days',
    label: 'Periodo promedio de pago',
    unit: 'days',
    description: 'Días que se tarda en pagar a los proveedores.',
    formula: 'Cuentas por pagar promedio / Compras × días del periodo',
    compute: (i) => {
      const r = div(avg(i.payablesOpen, i.payablesClose), purchases(i));
      return r == null ? null : r * i.days;
    },
  },
  {
    key: 'inventory_turnover',
    label: 'Rotación de existencias',
    unit: 'times',
    description: 'Veces que se renueva el inventario en el periodo.',
    formula: 'Costo de ventas / Existencias promedio',
    compute: (i) =>
      div(i.costOfSales, avg(i.inventoriesOpen, i.inventoriesClose)),
  },
  {
    key: 'inventory_days',
    label: 'Días de inventario',
    unit: 'days',
    description: 'Días que permanece el inventario en almacén.',
    formula: 'Existencias promedio / Costo de ventas × días del periodo',
    compute: (i) => {
      const r = div(avg(i.inventoriesOpen, i.inventoriesClose), i.costOfSales);
      return r == null ? null : r * i.days;
    },
  },
  {
    key: 'gross_margin',
    label: 'Margen bruto',
    unit: 'percent',
    description: 'Utilidad bruta sobre ventas netas.',
    formula: 'Utilidad bruta / Ventas netas × 100',
    compute: (i) => pct(i.grossProfit, i.netSales),
  },
  {
    key: 'operating_margin',
    label: 'Margen operativo',
    unit: 'percent',
    description: 'Utilidad operativa sobre ventas netas.',
    formula: 'Utilidad operativa / Ventas netas × 100',
    compute: (i) => pct(i.operatingIncome, i.netSales),
  },
  {
    key: 'net_margin',
    label: 'Margen neto',
    unit: 'percent',
    description: 'Resultado neto sobre ventas netas.',
    formula: 'Resultado neto / Ventas netas × 100',
    compute: (i) => pct(i.netIncome, i.netSales),
  },
  {
    key: 'roa',
    label: 'Rentabilidad del activo (ROA)',
    unit: 'percent',
    description: 'Resultado del periodo sobre el activo total al cierre.',
    formula: 'Resultado neto / Activo total × 100',
    compute: (i) => pct(i.netIncome, i.totalAssets),
  },
  {
    key: 'roe',
    label: 'Rentabilidad del patrimonio (ROE)',
    unit: 'percent',
    description: 'Resultado del periodo sobre el patrimonio al cierre.',
    formula: 'Resultado neto / Patrimonio × 100',
    compute: (i) => pct(i.netIncome, i.equity),
  },
];

function formatRatio(
  value: number | null,
  unit: FinancialRatioDto['unit'],
): string | null {
  if (value == null || !Number.isFinite(value)) return null;
  if (unit === 'days') return String(Math.round(value));
  return (Math.round(value * 100) / 100).toFixed(2);
}

export function computeFinancialRatios(
  current: RatioInput,
  prior?: RatioInput | null,
): FinancialRatioDto[] {
  return RATIO_SPECS.map((spec) => ({
    key: spec.key,
    label: spec.label,
    unit: spec.unit,
    description: spec.description,
    formula: spec.formula,
    value: formatRatio(spec.compute(current), spec.unit),
    priorValue: prior ? formatRatio(spec.compute(prior), spec.unit) : null,
  }));
}

// ---------------------------------------------------------------------------
// Motor
// ---------------------------------------------------------------------------

export class ContabilidadStatementsEngine {
  private accountsPromise: Promise<{
    list: LedgerAccount[];
    byId: Map<string, LedgerAccount>;
  }> | null = null;
  private readonly yearResults = new Map<number, Promise<number>>();

  constructor(private readonly reader: LedgerReader) {}

  private accountsMeta() {
    this.accountsPromise ??= this.reader.accounts().then((list) => ({
      list,
      byId: new Map(list.map((a) => [a.id, a])),
    }));
    return this.accountsPromise;
  }

  /** Resultado (haber − debe del EERR) de una ventana. */
  private async resultOf(dateFrom: string | null, dateTo: string) {
    const [{ byId }, totals] = await Promise.all([
      this.accountsMeta(),
      this.reader.totals({ dateFrom, dateTo }),
    ]);
    let r = 0;
    for (const [id, t] of totals) {
      const acc = byId.get(id);
      if (acc && isProfitAndLossAccount(acc)) r += profitContribution(t);
    }
    return r;
  }

  private yearResult(year: number): Promise<number> {
    let p = this.yearResults.get(year);
    if (!p) {
      p = this.resultOf(`${year}-01-01`, `${year}-12-31`);
      this.yearResults.set(year, p);
    }
    return p;
  }

  // -- Balance --------------------------------------------------------------

  async balanceSnapshot(asOf: string): Promise<BalanceSnapshot> {
    const year = Number(asOf.slice(0, 4));
    const [{ list, byId }, cumulative, closedYears, firstYear] =
      await Promise.all([
        this.accountsMeta(),
        this.reader.totals({ dateFrom: null, dateTo: asOf }),
        this.reader.closedYears(),
        this.reader.firstEntryYear(),
      ]);

    const lines = new Map<string, BalanceLine>();
    for (const [id, t] of cumulative) {
      const acc = byId.get(id);
      if (!acc || !isBalanceSheetType(acc.accountType)) continue;
      const section: BalanceLine['section'] =
        acc.accountType === CONTABILIDAD_ACCOUNT_TYPES.ASSET
          ? 'ASSET'
          : acc.accountType === CONTABILIDAD_ACCOUNT_TYPES.LIABILITY
            ? 'LIABILITY'
            : 'EQUITY';
      lines.set(id, {
        key: id,
        accountId: id,
        accountCode: acc.code,
        accountName: acc.name,
        accountType: acc.accountType,
        level: acc.level,
        section,
        classification:
          section === 'EQUITY'
            ? null
            : balanceClassification(acc.code, section),
        amount: accountBalanceFromTotals(
          acc.accountType,
          t.debit,
          t.credit,
          acc.code,
        ),
        order: 0,
      });
    }

    const currentYearResult = await this.resultOf(`${year}-01-01`, asOf);
    let priorYearsUnclosed = 0;
    const addToEquityAccount = (code: string, name: string, amount: number) => {
      const acc = list.find((a) => a.code === code);
      const key = acc?.id ?? `__${code}__`;
      const existing = lines.get(key);
      if (existing) {
        existing.amount += amount;
        return;
      }
      lines.set(key, {
        key,
        accountId: key,
        accountCode: code,
        accountName: acc?.name ?? name,
        accountType: CONTABILIDAD_ACCOUNT_TYPES.EQUITY,
        level: acc?.level ?? code.length - 1,
        section: 'EQUITY',
        classification: null,
        amount,
        order: 0,
      });
    };
    if (firstYear != null) {
      for (let y = firstYear; y < year; y++) {
        const r = await this.yearResult(y);
        if (!nz(r)) continue;
        if (closedYears.has(y)) {
          if (r >= 0)
            addToEquityAccount(
              CONTABILIDAD_ACCOUNTS.RETAINED_EARNINGS,
              'Utilidades no distribuidas',
              r,
            );
          else
            addToEquityAccount(
              CONTABILIDAD_ACCOUNTS.ACCUMULATED_LOSSES,
              'Pérdidas acumuladas',
              r,
            );
        } else {
          priorYearsUnclosed += r;
        }
      }
    }
    lines.set('__prior_years_result__', {
      key: '__prior_years_result__',
      accountId: '__prior_years_result__',
      accountCode: '—',
      accountName: 'Resultados acumulados de ejercicios anteriores',
      accountType: CONTABILIDAD_ACCOUNT_TYPES.EQUITY,
      level: 2,
      section: 'EQUITY',
      classification: null,
      amount: priorYearsUnclosed,
      order: 1,
    });
    lines.set('__net_income__', {
      key: '__net_income__',
      accountId: '__net_income__',
      accountCode: '—',
      accountName: 'Resultado del ejercicio',
      accountType: CONTABILIDAD_ACCOUNT_TYPES.EQUITY,
      level: 2,
      section: 'EQUITY',
      classification: null,
      amount: currentYearResult,
      order: 2,
    });

    const all = [...lines.values()];
    const sum = (pred: (l: BalanceLine) => boolean) =>
      all.filter(pred).reduce((s, l) => s + l.amount, 0);
    const currentAssets = sum(
      (l) => l.section === 'ASSET' && l.classification === 'CURRENT',
    );
    const nonCurrentAssets = sum(
      (l) => l.section === 'ASSET' && l.classification === 'NON_CURRENT',
    );
    const currentLiabilities = sum(
      (l) => l.section === 'LIABILITY' && l.classification === 'CURRENT',
    );
    const nonCurrentLiabilities = sum(
      (l) => l.section === 'LIABILITY' && l.classification === 'NON_CURRENT',
    );
    return {
      asOf,
      lines: all,
      currentAssets,
      nonCurrentAssets,
      assets: currentAssets + nonCurrentAssets,
      currentLiabilities,
      nonCurrentLiabilities,
      liabilities: currentLiabilities + nonCurrentLiabilities,
      equity: sum((l) => l.section === 'EQUITY'),
      currentYearResult,
      priorYearsUnclosed,
      assetGroup: (prefixes) =>
        sum(
          (l) =>
            l.section === 'ASSET' && startsWithAny(l.accountCode, prefixes),
        ),
      liabilityGroup: (prefixes) =>
        sum(
          (l) =>
            l.section === 'LIABILITY' && startsWithAny(l.accountCode, prefixes),
        ),
    };
  }

  static mergeBalance(
    current: BalanceSnapshot,
    prior: BalanceSnapshot | null,
  ): {
    assets: BalanceSheetGroupDto;
    liabilities: BalanceSheetGroupDto;
    equity: BalanceSheetSectionDto;
  } {
    const priorByKey = new Map(prior?.lines.map((l) => [l.key, l]) ?? []);
    const keys = new Set([
      ...current.lines.map((l) => l.key),
      ...(prior?.lines.map((l) => l.key) ?? []),
    ]);
    const curByKey = new Map(current.lines.map((l) => [l.key, l]));
    const merged: (FinancialStatementLineDto & {
      section: BalanceLine['section'];
      order: number;
    })[] = [];
    for (const key of keys) {
      const cur = curByKey.get(key);
      const prv = priorByKey.get(key);
      const meta = (cur ?? prv)!;
      const amount = cur?.amount ?? 0;
      const priorAmount = prior ? (prv?.amount ?? 0) : null;
      if (!nz(amount) && (priorAmount == null || !nz(priorAmount))) continue;
      merged.push({
        accountId: meta.accountId,
        accountCode: meta.accountCode,
        accountName: meta.accountName,
        accountType: meta.accountType,
        level: meta.level,
        amount: fmt(amount),
        priorAmount: fmtOrNull(priorAmount),
        classification: meta.classification,
        section: meta.section,
        order: meta.order,
      });
    }
    merged.sort(
      (a, b) => a.order - b.order || a.accountCode.localeCompare(b.accountCode),
    );
    const strip = (l: (typeof merged)[number]): FinancialStatementLineDto => ({
      accountId: l.accountId,
      accountCode: l.accountCode,
      accountName: l.accountName,
      accountType: l.accountType,
      level: l.level,
      amount: l.amount,
      priorAmount: l.priorAmount,
      classification: l.classification,
    });

    const section = (
      pred: (l: (typeof merged)[number]) => boolean,
      total: number,
      priorTotal: number | null,
    ): BalanceSheetSectionDto => ({
      lines: merged.filter(pred).map(strip),
      total: fmt(total),
      priorTotal: fmtOrNull(priorTotal),
    });
    const group = (
      sec: 'ASSET' | 'LIABILITY',
      totals: { cur: number; nonCur: number },
      priorTotals: { cur: number; nonCur: number } | null,
    ): BalanceSheetGroupDto => ({
      ...section(
        (l) => l.section === sec,
        totals.cur + totals.nonCur,
        priorTotals ? priorTotals.cur + priorTotals.nonCur : null,
      ),
      current: section(
        (l) => l.section === sec && l.classification === 'CURRENT',
        totals.cur,
        priorTotals?.cur ?? null,
      ),
      nonCurrent: section(
        (l) => l.section === sec && l.classification === 'NON_CURRENT',
        totals.nonCur,
        priorTotals?.nonCur ?? null,
      ),
    });

    return {
      assets: group(
        'ASSET',
        { cur: current.currentAssets, nonCur: current.nonCurrentAssets },
        prior
          ? { cur: prior.currentAssets, nonCur: prior.nonCurrentAssets }
          : null,
      ),
      liabilities: group(
        'LIABILITY',
        {
          cur: current.currentLiabilities,
          nonCur: current.nonCurrentLiabilities,
        },
        prior
          ? {
              cur: prior.currentLiabilities,
              nonCur: prior.nonCurrentLiabilities,
            }
          : null,
      ),
      equity: section(
        (l) => l.section === 'EQUITY',
        current.equity,
        prior?.equity ?? null,
      ),
    };
  }

  // -- Estado de resultados ---------------------------------------------------

  async incomeSnapshot(
    dateFrom: string,
    dateTo: string,
    format: IncomeStatementFormat,
  ): Promise<IncomeSnapshot> {
    const [{ byId }, totals] = await Promise.all([
      this.accountsMeta(),
      this.reader.totals({ dateFrom, dateTo }),
    ]);
    const layout = CONTABILIDAD_INCOME_STATEMENT_LAYOUT[format];
    const rows: IncomeSnapshot['rows'] = new Map(
      layout.map((r) => [r.key, { amount: 0, accounts: new Map() }]),
    );
    const income: IncomeSnapshot['income'] = new Map();
    const expenses: IncomeSnapshot['expenses'] = new Map();
    let netIncome = 0;

    for (const [id, t] of totals) {
      const acc = byId.get(id);
      if (!acc || !isProfitAndLossAccount(acc)) continue;
      const amount = profitContribution(t);
      if (!nz(amount)) continue;
      netIncome += amount;
      const rubro = incomeStatementRubro(
        acc.code,
        format,
        acc.analyticalDestinationCode,
      );
      const row = rows.get(rubro)!;
      row.amount += amount;
      row.accounts.set(id, { account: acc, amount });
      if (acc.accountType === CONTABILIDAD_ACCOUNT_TYPES.INCOME)
        income.set(id, { account: acc, amount });
      else expenses.set(id, { account: acc, amount: -amount });
    }

    for (const r of layout) {
      if (!r.sumOf) continue;
      rows.get(r.key)!.amount = r.sumOf.reduce(
        (s, k) => s + (rows.get(k)?.amount ?? 0),
        0,
      );
    }
    return { rows, income, expenses, netIncome };
  }

  static mergeIncome(
    format: IncomeStatementFormat,
    current: IncomeSnapshot,
    prior: IncomeSnapshot | null,
  ): {
    rows: IncomeStatementRowDto[];
    income: BalanceSheetSectionDto;
    expenses: BalanceSheetSectionDto;
  } {
    const rows = CONTABILIDAD_INCOME_STATEMENT_LAYOUT[format].map((r) => {
      const cur = current.rows.get(r.key)!;
      const prv = prior?.rows.get(r.key) ?? null;
      const ids = new Set([
        ...cur.accounts.keys(),
        ...(prv ? prv.accounts.keys() : []),
      ]);
      const accounts: IncomeStatementAccountDto[] = [...ids]
        .map((id) => {
          const c = cur.accounts.get(id);
          const p = prv?.accounts.get(id);
          const account = (c ?? p)!.account;
          return {
            accountId: id,
            accountCode: account.code,
            accountName: account.name,
            amount: fmt(c?.amount ?? 0),
            priorAmount: prior ? fmt(p?.amount ?? 0) : null,
          };
        })
        .sort((a, b) => a.accountCode.localeCompare(b.accountCode));
      return {
        key: r.key,
        label: r.label,
        kind: r.kind,
        amount: fmt(cur.amount),
        priorAmount: prior ? fmt(prv?.amount ?? 0) : null,
        accounts,
      };
    });

    const section = (
      cur: IncomeSnapshot['income'],
      prv: IncomeSnapshot['income'] | null,
    ): BalanceSheetSectionDto => {
      const ids = new Set([...cur.keys(), ...(prv ? prv.keys() : [])]);
      let total = 0;
      let priorTotal = 0;
      const lines: FinancialStatementLineDto[] = [...ids]
        .map((id) => {
          const c = cur.get(id);
          const p = prv?.get(id);
          const acc = (c ?? p)!.account;
          total += c?.amount ?? 0;
          priorTotal += p?.amount ?? 0;
          return {
            accountId: id,
            accountCode: acc.code,
            accountName: acc.name,
            accountType: acc.accountType,
            level: acc.level,
            amount: fmt(c?.amount ?? 0),
            priorAmount: prv ? fmt(p?.amount ?? 0) : null,
          };
        })
        .sort((a, b) => a.accountCode.localeCompare(b.accountCode));
      return {
        lines,
        total: fmt(total),
        priorTotal: prv ? fmt(priorTotal) : null,
      };
    };

    return {
      rows,
      income: section(current.income, prior?.income ?? null),
      expenses: section(current.expenses, prior?.expenses ?? null),
    };
  }

  // -- Flujo de efectivo ------------------------------------------------------

  private async cashBalance(asOf: string): Promise<number> {
    const [{ byId }, totals] = await Promise.all([
      this.accountsMeta(),
      this.reader.totals({ dateFrom: null, dateTo: asOf }),
    ]);
    let cash = 0;
    for (const [id, t] of totals) {
      const acc = byId.get(id);
      if (acc && isCashAccount(acc)) cash += t.debit - t.credit;
    }
    return cash;
  }

  async cashFlowSnapshot(
    dateFrom: string,
    dateTo: string,
    method: CashFlowMethod,
  ): Promise<CashFlowSnapshot> {
    const [{ list, byId }, window, openingCash] = await Promise.all([
      this.accountsMeta(),
      this.reader.totals({ dateFrom, dateTo }),
      this.cashBalance(previousDay(dateFrom)),
    ]);
    const lines: CashFlowSnapshot['lines'] = new Map();
    const add = (group: CashFlowGroup, amount: number) => {
      const l = lines.get(group.key) ?? { group, amount: 0 };
      l.amount += amount;
      lines.set(group.key, l);
    };

    let cashDelta = 0;
    for (const [id, t] of window) {
      const acc = byId.get(id);
      if (acc && isCashAccount(acc)) cashDelta += t.debit - t.credit;
    }

    if (method === 'INDIRECT') {
      add(INDIRECT_FIXED.NET_INCOME, 0);
      let addBack = 0;
      let contra = 0;
      for (const [id, t] of window) {
        const acc = byId.get(id);
        if (!acc || isCashAccount(acc)) continue;
        const cr = t.credit - t.debit;
        if (isProfitAndLossAccount(acc)) {
          add(INDIRECT_FIXED.NET_INCOME, cr);
          if (acc.code.startsWith('68')) addBack += t.debit - t.credit;
          continue;
        }
        if (!isBalanceSheetType(acc.accountType)) {
          add(INDIRECT_FIXED.OTHER_ITEMS, cr);
          continue;
        }
        if (
          startsWithAny(
            acc.code,
            CONTABILIDAD_CASH_FLOW_NON_CASH_CONTRA_PREFIXES,
          )
        ) {
          contra += cr;
          continue;
        }
        add(
          resolveByLongestPrefix(
            CONTABILIDAD_INDIRECT_GROUP_BY_PREFIX,
            acc.code,
          ) ?? CONTABILIDAD_INDIRECT_GROUPS.OTHER_OPERATING,
          cr,
        );
      }
      add(INDIRECT_FIXED.NON_CASH, addBack);
      add(INDIRECT_FIXED.CONTRA_OTHER, contra - addBack);
    } else {
      const cashIds = list.filter(isCashAccount).map((a) => a.id);
      const entries = cashIds.length
        ? await this.reader.entriesTouching({ dateFrom, dateTo }, cashIds)
        : [];
      const cashSet = new Set(cashIds);
      for (const e of entries) {
        for (const l of e.lines) {
          if (cashSet.has(l.accountId)) continue;
          const acc = byId.get(l.accountId);
          const group =
            (acc &&
              resolveByLongestPrefix(
                CONTABILIDAD_DIRECT_GROUP_BY_PREFIX,
                acc.code,
              )) ||
            CONTABILIDAD_DIRECT_GROUPS.OTHER_OPERATING;
          add(group, l.credit - l.debit);
        }
      }
    }

    const totals: Record<CashFlowActivity, number> = {
      OPERATING: 0,
      INVESTING: 0,
      FINANCING: 0,
    };
    for (const l of lines.values()) totals[l.group.activity] += l.amount;
    return {
      lines,
      totals,
      net: totals.OPERATING + totals.INVESTING + totals.FINANCING,
      openingCash,
      closingCash: openingCash + cashDelta,
    };
  }

  static mergeCashFlow(
    method: CashFlowMethod,
    current: CashFlowSnapshot,
    prior: CashFlowSnapshot | null,
  ): CashFlowSectionDto[] {
    const order = method === 'INDIRECT' ? INDIRECT_ORDER : DIRECT_ORDER;
    const activities: CashFlowActivity[] = [
      'OPERATING',
      'INVESTING',
      'FINANCING',
    ];
    return activities.map((activity) => {
      const lines: CashFlowLineDto[] = [];
      for (const group of order) {
        if (group.activity !== activity) continue;
        const cur = current.lines.get(group.key)?.amount ?? 0;
        const prv = prior ? (prior.lines.get(group.key)?.amount ?? 0) : null;
        const structural = group.key === INDIRECT_FIXED.NET_INCOME.key;
        if (!structural && !nz(cur) && (prv == null || !nz(prv))) continue;
        lines.push({
          key: group.key,
          label: group.label,
          amount: fmt(cur),
          priorAmount: fmtOrNull(prv),
        });
      }
      return {
        activity,
        label: CONTABILIDAD_CASH_FLOW_ACTIVITY_LABELS[activity],
        lines,
        total: fmt(current.totals[activity]),
        priorTotal: prior ? fmt(prior.totals[activity]) : null,
      };
    });
  }

  // -- Ratios -----------------------------------------------------------------

  async ratioInput(dateFrom: string, dateTo: string): Promise<RatioInput> {
    const [close, open, income] = await Promise.all([
      this.balanceSnapshot(dateTo),
      this.balanceSnapshot(previousDay(dateFrom)),
      this.incomeSnapshot(dateFrom, dateTo, 'NATURALEZA'),
    ]);
    const row = (k: IncomeStatementRowKey) => income.rows.get(k)?.amount ?? 0;
    const P = CONTABILIDAD_RATIO_PREFIXES;
    return {
      days: daysInclusive(dateFrom, dateTo),
      netSales: row('VENTAS_NETAS'),
      costOfSales: -row('COSTO_VENTAS'),
      grossProfit: row('UTILIDAD_BRUTA'),
      operatingIncome: row('UTILIDAD_OPERATIVA'),
      netIncome: row('RESULTADO_NETO'),
      currentAssets: close.currentAssets,
      currentLiabilities: close.currentLiabilities,
      inventories: close.assetGroup(P.INVENTORIES),
      prepaid: close.assetGroup(P.PREPAID),
      totalAssets: close.assets,
      totalLiabilities: close.liabilities,
      equity: close.equity,
      receivablesOpen: open.assetGroup(P.RECEIVABLES),
      receivablesClose: close.assetGroup(P.RECEIVABLES),
      payablesOpen: open.liabilityGroup(P.PAYABLES),
      payablesClose: close.liabilityGroup(P.PAYABLES),
      inventoriesOpen: open.assetGroup(P.INVENTORIES),
      inventoriesClose: close.assetGroup(P.INVENTORIES),
    };
  }

  async keyBalances(asOf: string): Promise<FinancialKeyBalancesDto> {
    const s = await this.balanceSnapshot(asOf);
    const P = CONTABILIDAD_RATIO_PREFIXES;
    const r = roundPenAmount;
    return {
      cash: r(s.assetGroup(P.CASH)),
      receivables: r(s.assetGroup(P.RECEIVABLES)),
      payables: r(s.liabilityGroup(P.PAYABLES)),
      inventories: r(s.assetGroup(P.INVENTORIES)),
      currentAssets: r(s.currentAssets),
      currentLiabilities: r(s.currentLiabilities),
      totalAssets: r(s.assets),
      totalLiabilities: r(s.liabilities),
      equity: r(s.equity),
    };
  }

  // -- Balance de comprobación -----------------------------------------------

  async trialBalance(
    dateFrom: string,
    dateTo: string,
    costCenterId?: string | null,
  ): Promise<FinancialTrialBalanceDto> {
    const yearStart = `${dateFrom.slice(0, 4)}-01-01`;
    const dayBefore = previousDay(dateFrom);
    const [{ byId }, window, openingBalance, openingResult] = await Promise.all(
      [
        this.accountsMeta(),
        this.reader.totals({ dateFrom, dateTo, costCenterId }),
        this.reader.totals({ dateFrom: null, dateTo: dayBefore, costCenterId }),
        dateFrom > yearStart
          ? this.reader.totals({
              dateFrom: yearStart,
              dateTo: dayBefore,
              costCenterId,
            })
          : Promise.resolve(new Map<string, AccountTotals>()),
      ],
    );
    const ids = new Set<string>(window.keys());
    for (const [id] of openingBalance) {
      const acc = byId.get(id);
      if (acc && isBalanceSheetType(acc.accountType)) ids.add(id);
    }
    for (const [id] of openingResult) {
      const acc = byId.get(id);
      if (acc && !isBalanceSheetType(acc.accountType)) ids.add(id);
    }

    let totalDebit = 0;
    let totalCredit = 0;
    const lines = [...ids]
      .map((id) => {
        const acc = byId.get(id);
        if (!acc) return null;
        const w = window.get(id) ?? { debit: 0, credit: 0 };
        const o = (isBalanceSheetType(acc.accountType)
          ? openingBalance.get(id)
          : openingResult.get(id)) ?? { debit: 0, credit: 0 };
        const opening = accountBalanceFromTotals(
          acc.accountType,
          o.debit,
          o.credit,
          acc.code,
        );
        const movement = accountBalanceFromTotals(
          acc.accountType,
          w.debit,
          w.credit,
          acc.code,
        );
        if (!nz(opening) && !nz(w.debit) && !nz(w.credit)) return null;
        totalDebit += w.debit;
        totalCredit += w.credit;
        return {
          accountId: id,
          accountCode: acc.code,
          accountName: acc.name,
          accountType: acc.accountType,
          accountTypeLabel:
            CONTABILIDAD_ACCOUNT_TYPE_LABELS[
              acc.accountType as keyof typeof CONTABILIDAD_ACCOUNT_TYPE_LABELS
            ] ?? acc.accountType,
          openingBalance: fmt(opening),
          totalDebit: fmt(w.debit),
          totalCredit: fmt(w.credit),
          balance: fmt(opening + movement),
        };
      })
      .filter((l): l is NonNullable<typeof l> => l != null)
      .sort((a, b) => a.accountCode.localeCompare(b.accountCode));
    return {
      lines,
      totalDebit: fmt(totalDebit),
      totalCredit: fmt(totalCredit),
    };
  }
}
