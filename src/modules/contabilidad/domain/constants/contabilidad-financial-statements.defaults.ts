/**
 * Tablas de presentación de los estados financieros (formato SMV / NIC 1 y NIC 7)
 * a partir del PCGE 2019. Cada tabla se resuelve por el prefijo más largo.
 *
 * Convención de signos de los estados:
 * - Estado de resultados: importe = haber − debe (positivo aumenta el resultado,
 *   negativo lo reduce). Así «Costo de ventas» y los gastos salen negativos.
 * - Flujo de efectivo: positivo = entrada de efectivo, negativo = salida.
 */
import { CONTABILIDAD_JOURNAL_ENTRY_KIND } from './contabilidad-journal.defaults';

/**
 * Clases de asiento que los estados financieros no consideran:
 * - CIERRE y DESTINO: los genera el cierre anual y dejarían en cero el EERR de
 *   diciembre y el balance al 31/12.
 * - APERTURA: los saldos se acumulan desde el primer asiento de la entidad,
 *   así que reabrir los saldos el 1 de enero los contaría dos veces.
 * Las reversiones de estos asientos (reapertura) también se excluyen.
 */
export const CONTABILIDAD_STATEMENT_EXCLUDED_ENTRY_KINDS: readonly string[] = [
  CONTABILIDAD_JOURNAL_ENTRY_KIND.APERTURA,
  CONTABILIDAD_JOURNAL_ENTRY_KIND.CIERRE,
  CONTABILIDAD_JOURNAL_ENTRY_KIND.DESTINO,
];

/** Resuelve un código por el prefijo más largo presente en la tabla. */
export function resolveByLongestPrefix<T>(
  table: Readonly<Record<string, T>>,
  code: string,
): T | null {
  for (let len = code.length; len >= 1; len--) {
    const hit = table[code.slice(0, len)];
    if (hit !== undefined) return hit;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Estado de resultados
// ---------------------------------------------------------------------------

export type IncomeStatementRubro =
  | 'VENTAS_NETAS'
  | 'COSTO_VENTAS'
  | 'GASTOS_PERSONAL'
  | 'SERVICIOS_TERCEROS'
  | 'TRIBUTOS'
  | 'OTROS_GASTOS_GESTION'
  | 'VALUACION_DETERIORO'
  | 'OTROS_INGRESOS_GESTION'
  | 'GASTOS_VENTA'
  | 'GASTOS_ADMINISTRACION'
  | 'INGRESOS_FINANCIEROS'
  | 'GASTOS_FINANCIEROS'
  | 'DIFERENCIA_CAMBIO'
  | 'OTROS_INGRESOS_GASTOS'
  | 'IMPUESTO_RENTA';

/** Rubro por naturaleza (elementos 6 y 7, 87 y 88). La 79 no participa. */
export const CONTABILIDAD_INCOME_RUBRO_BY_PREFIX: Readonly<
  Record<string, IncomeStatementRubro>
> = {
  '70': 'VENTAS_NETAS',
  '74': 'VENTAS_NETAS',
  '60': 'COSTO_VENTAS',
  '61': 'COSTO_VENTAS',
  '69': 'COSTO_VENTAS',
  '71': 'COSTO_VENTAS',
  '72': 'COSTO_VENTAS',
  '73': 'COSTO_VENTAS',
  '62': 'GASTOS_PERSONAL',
  '63': 'SERVICIOS_TERCEROS',
  '64': 'TRIBUTOS',
  '65': 'OTROS_GASTOS_GESTION',
  '68': 'VALUACION_DETERIORO',
  '78': 'VALUACION_DETERIORO',
  '75': 'OTROS_INGRESOS_GESTION',
  '77': 'INGRESOS_FINANCIEROS',
  '67': 'GASTOS_FINANCIEROS',
  '676': 'DIFERENCIA_CAMBIO',
  '776': 'DIFERENCIA_CAMBIO',
  '66': 'OTROS_INGRESOS_GASTOS',
  '76': 'OTROS_INGRESOS_GASTOS',
  '87': 'OTROS_INGRESOS_GASTOS',
  '88': 'IMPUESTO_RENTA',
};

/**
 * Por función: los gastos operativos (62–65, 68, 78) se presentan según la
 * cuenta 9x de destino configurada en la cuenta de gasto. Sin destino:
 * 65 → otros gastos operativos; el resto → gastos de administración.
 */
export const CONTABILIDAD_FUNCTION_RUBRO_BY_DESTINATION: Readonly<
  Record<string, IncomeStatementRubro>
> = {
  '90': 'COSTO_VENTAS',
  '91': 'COSTO_VENTAS',
  '92': 'COSTO_VENTAS',
  '93': 'COSTO_VENTAS',
  '94': 'GASTOS_ADMINISTRACION',
  '95': 'GASTOS_VENTA',
  '97': 'GASTOS_FINANCIEROS',
};

export const CONTABILIDAD_INCOME_RUBRO_LABELS: Record<
  IncomeStatementRubro,
  string
> = {
  VENTAS_NETAS: 'Ventas netas',
  COSTO_VENTAS: 'Costo de ventas',
  GASTOS_PERSONAL: 'Gastos de personal',
  SERVICIOS_TERCEROS: 'Servicios prestados por terceros',
  TRIBUTOS: 'Tributos',
  OTROS_GASTOS_GESTION: 'Otros gastos de gestión',
  VALUACION_DETERIORO: 'Depreciación, amortización, provisiones y deterioro',
  OTROS_INGRESOS_GESTION: 'Otros ingresos de gestión',
  GASTOS_VENTA: 'Gastos de venta',
  GASTOS_ADMINISTRACION: 'Gastos de administración',
  INGRESOS_FINANCIEROS: 'Ingresos financieros',
  GASTOS_FINANCIEROS: 'Gastos financieros',
  DIFERENCIA_CAMBIO: 'Diferencia de cambio neta',
  OTROS_INGRESOS_GASTOS: 'Otros ingresos y gastos',
  IMPUESTO_RENTA: 'Impuesto a la renta',
};

export type IncomeStatementFormat = 'NATURALEZA' | 'FUNCION';

export type IncomeStatementRowKey =
  | IncomeStatementRubro
  | 'UTILIDAD_BRUTA'
  | 'GASTOS_OPERATIVOS'
  | 'UTILIDAD_OPERATIVA'
  | 'OTROS_TOTAL'
  | 'RESULTADO_ANTES_IMPUESTOS'
  | 'RESULTADO_NETO';

export interface IncomeStatementLayoutRow {
  key: IncomeStatementRowKey;
  label: string;
  kind: 'line' | 'subtotal' | 'total';
  /** Para subtotales: claves que suma. */
  sumOf?: readonly IncomeStatementRowKey[];
}

const OPERATING_NATURE: IncomeStatementRubro[] = [
  'GASTOS_PERSONAL',
  'SERVICIOS_TERCEROS',
  'TRIBUTOS',
  'OTROS_GASTOS_GESTION',
  'VALUACION_DETERIORO',
  'OTROS_INGRESOS_GESTION',
];
const OPERATING_FUNCTION: IncomeStatementRubro[] = [
  'GASTOS_VENTA',
  'GASTOS_ADMINISTRACION',
  'OTROS_INGRESOS_GESTION',
  'OTROS_GASTOS_GESTION',
];
const OTHER_RUBROS: IncomeStatementRubro[] = [
  'INGRESOS_FINANCIEROS',
  'GASTOS_FINANCIEROS',
  'DIFERENCIA_CAMBIO',
  'OTROS_INGRESOS_GASTOS',
];

function layout(operating: IncomeStatementRubro[]): IncomeStatementLayoutRow[] {
  const line = (key: IncomeStatementRubro): IncomeStatementLayoutRow => ({
    key,
    label: CONTABILIDAD_INCOME_RUBRO_LABELS[key],
    kind: 'line',
  });
  return [
    line('VENTAS_NETAS'),
    line('COSTO_VENTAS'),
    {
      key: 'UTILIDAD_BRUTA',
      label: 'Utilidad bruta',
      kind: 'subtotal',
      sumOf: ['VENTAS_NETAS', 'COSTO_VENTAS'],
    },
    ...operating.map(line),
    {
      key: 'GASTOS_OPERATIVOS',
      label: 'Gastos operativos',
      kind: 'subtotal',
      sumOf: operating,
    },
    {
      key: 'UTILIDAD_OPERATIVA',
      label: 'Utilidad operativa',
      kind: 'subtotal',
      sumOf: ['UTILIDAD_BRUTA', 'GASTOS_OPERATIVOS'],
    },
    ...OTHER_RUBROS.map(line),
    {
      key: 'OTROS_TOTAL',
      label: 'Otros ingresos (gastos)',
      kind: 'subtotal',
      sumOf: OTHER_RUBROS,
    },
    {
      key: 'RESULTADO_ANTES_IMPUESTOS',
      label: 'Resultado antes de impuestos',
      kind: 'subtotal',
      sumOf: ['UTILIDAD_OPERATIVA', 'OTROS_TOTAL'],
    },
    line('IMPUESTO_RENTA'),
    {
      key: 'RESULTADO_NETO',
      label: 'Resultado neto del ejercicio',
      kind: 'total',
      sumOf: ['RESULTADO_ANTES_IMPUESTOS', 'IMPUESTO_RENTA'],
    },
  ];
}

export const CONTABILIDAD_INCOME_STATEMENT_LAYOUT: Record<
  IncomeStatementFormat,
  readonly IncomeStatementLayoutRow[]
> = {
  NATURALEZA: layout(OPERATING_NATURE),
  FUNCION: layout(OPERATING_FUNCTION),
};

export const CONTABILIDAD_INCOME_STATEMENT_FORMAT_LABELS: Record<
  IncomeStatementFormat,
  string
> = {
  NATURALEZA: 'Por naturaleza',
  FUNCION: 'Por función',
};

/** Rubro de una cuenta de resultados según el formato. */
export function incomeStatementRubro(
  code: string,
  format: IncomeStatementFormat,
  analyticalDestinationCode?: string | null,
): IncomeStatementRubro {
  const nature =
    resolveByLongestPrefix(CONTABILIDAD_INCOME_RUBRO_BY_PREFIX, code) ??
    'OTROS_INGRESOS_GASTOS';
  if (format === 'NATURALEZA') return nature;
  const isOperatingNature =
    nature === 'GASTOS_PERSONAL' ||
    nature === 'SERVICIOS_TERCEROS' ||
    nature === 'TRIBUTOS' ||
    nature === 'OTROS_GASTOS_GESTION' ||
    nature === 'VALUACION_DETERIORO';
  if (!isOperatingNature) return nature;
  const destination = analyticalDestinationCode?.trim();
  if (destination) {
    const byDestination = resolveByLongestPrefix(
      CONTABILIDAD_FUNCTION_RUBRO_BY_DESTINATION,
      destination,
    );
    if (byDestination) return byDestination;
  }
  return nature === 'OTROS_GASTOS_GESTION'
    ? 'OTROS_GASTOS_GESTION'
    : 'GASTOS_ADMINISTRACION';
}

// ---------------------------------------------------------------------------
// Estado de situación financiera
// ---------------------------------------------------------------------------

export type BalanceClassification = 'CURRENT' | 'NON_CURRENT';

/** Activos no corrientes (elemento 3). El resto del activo es corriente. */
export const CONTABILIDAD_NON_CURRENT_ASSET_PREFIXES: readonly string[] = [
  '30',
  '31',
  '32',
  '33',
  '34',
  '35',
  '36',
  '37',
  '38',
  '39',
];

/** Pasivos no corrientes. 45 (obligaciones financieras) se presenta corriente. */
export const CONTABILIDAD_NON_CURRENT_LIABILITY_PREFIXES: readonly string[] = [
  '49',
];

export function balanceClassification(
  code: string,
  section: 'ASSET' | 'LIABILITY',
): BalanceClassification {
  const prefixes =
    section === 'ASSET'
      ? CONTABILIDAD_NON_CURRENT_ASSET_PREFIXES
      : CONTABILIDAD_NON_CURRENT_LIABILITY_PREFIXES;
  return prefixes.some((p) => code.startsWith(p)) ? 'NON_CURRENT' : 'CURRENT';
}

export const CONTABILIDAD_BALANCE_CLASSIFICATION_LABELS: Record<
  BalanceClassification,
  string
> = { CURRENT: 'Corriente', NON_CURRENT: 'No corriente' };

/** Grupos que usan los ratios. */
export const CONTABILIDAD_RATIO_PREFIXES = {
  CASH: ['10'],
  RECEIVABLES: ['12', '13'],
  /** Existencias netas de desvalorización (29). */
  INVENTORIES: ['20', '21', '22', '23', '24', '25', '26', '27', '28', '29'],
  PREPAID: ['18'],
  PAYABLES: ['42', '43'],
} as const;

// ---------------------------------------------------------------------------
// Flujo de efectivo (NIC 7)
// ---------------------------------------------------------------------------

export type CashFlowActivity = 'OPERATING' | 'INVESTING' | 'FINANCING';

export interface CashFlowGroup {
  key: string;
  label: string;
  activity: CashFlowActivity;
}

const g = (
  key: string,
  label: string,
  activity: CashFlowActivity,
): CashFlowGroup => ({ key, label, activity });

/** Cuentas valuadoras y provisiones que se cargan contra la 68. */
export const CONTABILIDAD_CASH_FLOW_NON_CASH_CONTRA_PREFIXES: readonly string[] =
  ['19', '29', '36', '39', '48'];

export const CONTABILIDAD_INDIRECT_GROUPS = {
  RECEIVABLES: g(
    'receivables',
    '(Aumento) disminución de cuentas por cobrar comerciales',
    'OPERATING',
  ),
  OTHER_RECEIVABLES: g(
    'other_receivables',
    '(Aumento) disminución de otras cuentas por cobrar',
    'OPERATING',
  ),
  INVENTORIES: g(
    'inventories',
    '(Aumento) disminución de existencias',
    'OPERATING',
  ),
  PREPAID: g(
    'prepaid',
    '(Aumento) disminución de gastos pagados por anticipado',
    'OPERATING',
  ),
  PAYABLES: g(
    'payables',
    'Aumento (disminución) de cuentas por pagar comerciales',
    'OPERATING',
  ),
  TAXES: g('taxes', 'Aumento (disminución) de tributos por pagar', 'OPERATING'),
  PAYROLL: g(
    'payroll',
    'Aumento (disminución) de remuneraciones por pagar',
    'OPERATING',
  ),
  OTHER_PAYABLES: g(
    'other_payables',
    'Aumento (disminución) de otras cuentas por pagar',
    'OPERATING',
  ),
  OTHER_OPERATING: g(
    'other_operating',
    'Otros activos y pasivos de operación',
    'OPERATING',
  ),
  FINANCIAL_INVESTMENTS: g(
    'financial_investments',
    'Inversiones financieras',
    'INVESTING',
  ),
  PPE: g(
    'ppe',
    'Inversiones inmobiliarias, inmuebles, maquinaria y equipo',
    'INVESTING',
  ),
  INTANGIBLES: g('intangibles', 'Activos intangibles', 'INVESTING'),
  OTHER_INVESTING: g(
    'other_investing',
    'Otros activos no corrientes',
    'INVESTING',
  ),
  LOANS: g('loans', 'Obligaciones financieras (préstamos)', 'FINANCING'),
  SHAREHOLDERS: g(
    'shareholders',
    'Cuentas por pagar a accionistas (dividendos)',
    'FINANCING',
  ),
  CAPITAL: g('capital', 'Aportes de capital', 'FINANCING'),
  RETAINED: g(
    'retained',
    'Dividendos y otros movimientos de resultados acumulados',
    'FINANCING',
  ),
  OTHER_EQUITY: g(
    'other_equity',
    'Otros movimientos patrimoniales',
    'FINANCING',
  ),
} as const;

/** Cuentas de balance (sin efectivo ni valuadoras) → grupo del método indirecto. */
export const CONTABILIDAD_INDIRECT_GROUP_BY_PREFIX: Readonly<
  Record<string, CashFlowGroup>
> = {
  '11': CONTABILIDAD_INDIRECT_GROUPS.FINANCIAL_INVESTMENTS,
  '12': CONTABILIDAD_INDIRECT_GROUPS.RECEIVABLES,
  '13': CONTABILIDAD_INDIRECT_GROUPS.RECEIVABLES,
  '14': CONTABILIDAD_INDIRECT_GROUPS.OTHER_RECEIVABLES,
  '16': CONTABILIDAD_INDIRECT_GROUPS.OTHER_RECEIVABLES,
  '17': CONTABILIDAD_INDIRECT_GROUPS.OTHER_RECEIVABLES,
  '18': CONTABILIDAD_INDIRECT_GROUPS.PREPAID,
  '2': CONTABILIDAD_INDIRECT_GROUPS.INVENTORIES,
  '30': CONTABILIDAD_INDIRECT_GROUPS.FINANCIAL_INVESTMENTS,
  '31': CONTABILIDAD_INDIRECT_GROUPS.PPE,
  '32': CONTABILIDAD_INDIRECT_GROUPS.PPE,
  '33': CONTABILIDAD_INDIRECT_GROUPS.PPE,
  '34': CONTABILIDAD_INDIRECT_GROUPS.INTANGIBLES,
  '35': CONTABILIDAD_INDIRECT_GROUPS.OTHER_INVESTING,
  '37': CONTABILIDAD_INDIRECT_GROUPS.OTHER_OPERATING,
  '38': CONTABILIDAD_INDIRECT_GROUPS.OTHER_INVESTING,
  '40': CONTABILIDAD_INDIRECT_GROUPS.TAXES,
  '41': CONTABILIDAD_INDIRECT_GROUPS.PAYROLL,
  '42': CONTABILIDAD_INDIRECT_GROUPS.PAYABLES,
  '43': CONTABILIDAD_INDIRECT_GROUPS.PAYABLES,
  '44': CONTABILIDAD_INDIRECT_GROUPS.SHAREHOLDERS,
  '45': CONTABILIDAD_INDIRECT_GROUPS.LOANS,
  '46': CONTABILIDAD_INDIRECT_GROUPS.OTHER_PAYABLES,
  '47': CONTABILIDAD_INDIRECT_GROUPS.OTHER_PAYABLES,
  '49': CONTABILIDAD_INDIRECT_GROUPS.OTHER_OPERATING,
  '50': CONTABILIDAD_INDIRECT_GROUPS.CAPITAL,
  '51': CONTABILIDAD_INDIRECT_GROUPS.CAPITAL,
  '52': CONTABILIDAD_INDIRECT_GROUPS.CAPITAL,
  '56': CONTABILIDAD_INDIRECT_GROUPS.OTHER_EQUITY,
  '57': CONTABILIDAD_INDIRECT_GROUPS.OTHER_EQUITY,
  '58': CONTABILIDAD_INDIRECT_GROUPS.OTHER_EQUITY,
  '59': CONTABILIDAD_INDIRECT_GROUPS.RETAINED,
};

export const CONTABILIDAD_DIRECT_GROUPS = {
  COLLECTIONS: g(
    'collections',
    'Cobranza de venta de bienes y prestación de servicios',
    'OPERATING',
  ),
  OTHER_COLLECTIONS: g(
    'other_collections',
    'Otros cobros de operación',
    'OPERATING',
  ),
  SUPPLIERS: g(
    'suppliers',
    'Pago a proveedores de bienes y servicios',
    'OPERATING',
  ),
  PAYROLL: g(
    'payroll',
    'Pago de remuneraciones y beneficios sociales',
    'OPERATING',
  ),
  TAXES: g('taxes', 'Pago de tributos', 'OPERATING'),
  OTHER_OPERATING: g(
    'other_operating',
    'Otros cobros (pagos) de operación',
    'OPERATING',
  ),
  INVESTMENTS: g(
    'investments',
    'Compra (venta) de inversiones financieras',
    'INVESTING',
  ),
  PPE: g(
    'ppe',
    'Compra (venta) de inmuebles, maquinaria, equipo e intangibles',
    'INVESTING',
  ),
  LOANS: g('loans', 'Obtención (amortización) de préstamos', 'FINANCING'),
  CAPITAL: g('capital', 'Aportes de capital', 'FINANCING'),
  DIVIDENDS: g('dividends', 'Pago de dividendos', 'FINANCING'),
} as const;

/** Contrapartida de una línea de caja → rubro del método directo. */
export const CONTABILIDAD_DIRECT_GROUP_BY_PREFIX: Readonly<
  Record<string, CashFlowGroup>
> = {
  '11': CONTABILIDAD_DIRECT_GROUPS.INVESTMENTS,
  '12': CONTABILIDAD_DIRECT_GROUPS.COLLECTIONS,
  '13': CONTABILIDAD_DIRECT_GROUPS.COLLECTIONS,
  '70': CONTABILIDAD_DIRECT_GROUPS.COLLECTIONS,
  '14': CONTABILIDAD_DIRECT_GROUPS.OTHER_COLLECTIONS,
  '16': CONTABILIDAD_DIRECT_GROUPS.OTHER_COLLECTIONS,
  '17': CONTABILIDAD_DIRECT_GROUPS.OTHER_COLLECTIONS,
  '73': CONTABILIDAD_DIRECT_GROUPS.OTHER_COLLECTIONS,
  '75': CONTABILIDAD_DIRECT_GROUPS.OTHER_COLLECTIONS,
  '77': CONTABILIDAD_DIRECT_GROUPS.OTHER_COLLECTIONS,
  '18': CONTABILIDAD_DIRECT_GROUPS.SUPPLIERS,
  '2': CONTABILIDAD_DIRECT_GROUPS.SUPPLIERS,
  '42': CONTABILIDAD_DIRECT_GROUPS.SUPPLIERS,
  '43': CONTABILIDAD_DIRECT_GROUPS.SUPPLIERS,
  '60': CONTABILIDAD_DIRECT_GROUPS.SUPPLIERS,
  '61': CONTABILIDAD_DIRECT_GROUPS.SUPPLIERS,
  '63': CONTABILIDAD_DIRECT_GROUPS.SUPPLIERS,
  '41': CONTABILIDAD_DIRECT_GROUPS.PAYROLL,
  '62': CONTABILIDAD_DIRECT_GROUPS.PAYROLL,
  '40': CONTABILIDAD_DIRECT_GROUPS.TAXES,
  '64': CONTABILIDAD_DIRECT_GROUPS.TAXES,
  '88': CONTABILIDAD_DIRECT_GROUPS.TAXES,
  '30': CONTABILIDAD_DIRECT_GROUPS.INVESTMENTS,
  '3': CONTABILIDAD_DIRECT_GROUPS.PPE,
  '45': CONTABILIDAD_DIRECT_GROUPS.LOANS,
  '50': CONTABILIDAD_DIRECT_GROUPS.CAPITAL,
  '51': CONTABILIDAD_DIRECT_GROUPS.CAPITAL,
  '52': CONTABILIDAD_DIRECT_GROUPS.CAPITAL,
  '44': CONTABILIDAD_DIRECT_GROUPS.DIVIDENDS,
  '59': CONTABILIDAD_DIRECT_GROUPS.DIVIDENDS,
};

export const CONTABILIDAD_CASH_FLOW_ACTIVITY_LABELS: Record<
  CashFlowActivity,
  string
> = {
  OPERATING: 'Actividades de operación',
  INVESTING: 'Actividades de inversión',
  FINANCING: 'Actividades de financiamiento',
};

export type CashFlowMethod = 'INDIRECT' | 'DIRECT';

export const CONTABILIDAD_CASH_FLOW_METHOD_LABELS: Record<
  CashFlowMethod,
  string
> = {
  INDIRECT: 'Método indirecto',
  DIRECT: 'Método directo',
};

/** Selección de periodo de los reportes. */
export type FinancialReportScope = 'PERIOD' | 'YTD' | 'RANGE';
export type FinancialReportCompare = 'PRIOR_PERIOD' | 'PRIOR_YEAR' | 'NONE';

export const CONTABILIDAD_REPORT_SCOPE_LABELS: Record<
  FinancialReportScope,
  string
> = {
  PERIOD: 'Periodo',
  YTD: 'Acumulado del año',
  RANGE: 'Rango de fechas',
};

export const CONTABILIDAD_REPORT_COMPARE_LABELS: Record<
  FinancialReportCompare,
  string
> = {
  PRIOR_PERIOD: 'Periodo anterior',
  PRIOR_YEAR: 'Mismo periodo del año anterior',
  NONE: 'Sin comparación',
};
