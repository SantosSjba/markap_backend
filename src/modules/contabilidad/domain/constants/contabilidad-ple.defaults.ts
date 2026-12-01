export const CONTABILIDAD_PLE_APP_SLUG = 'contabilidad';

/** Códigos de libro electrónico SUNAT (tabla 8 del PLE). */
export const CONTABILIDAD_PLE_BOOK_CODE = {
  CAJA_BANCOS_EFECTIVO: '010100',
  CAJA_BANCOS_CUENTA_CORRIENTE: '010200',
  INVENTARIOS_BALANCES: '030100',
  LIBRO_DIARIO: '050100',
  LIBRO_DIARIO_SIMPLIFICADO: '050200',
  PLAN_CUENTAS: '050300',
  PLAN_CUENTAS_SIMPLIFICADO: '050400',
  LIBRO_MAYOR: '060100',
  REGISTRO_COMPRAS: '080100',
  INVENTARIO_PERMANENTE_VALORIZADO: '130100',
  REGISTRO_VENTAS: '140100',
} as const;

/** @deprecated alias del código anterior (1.1). */
export const CONTABILIDAD_PLE_BOOK_CODE_CAJA_BANCOS =
  CONTABILIDAD_PLE_BOOK_CODE.CAJA_BANCOS_EFECTIVO;

export type ContabilidadPleBookCode =
  (typeof CONTABILIDAD_PLE_BOOK_CODE)[keyof typeof CONTABILIDAD_PLE_BOOK_CODE];

/** Libros SIRE (no PLE): Registro de Ventas e Ingresos Electrónico y Registro de Compras Electrónico. */
export const CONTABILIDAD_SIRE_BOOK_CODE = {
  RVIE: '140400',
  RCE: '080400',
} as const;

export interface ContabilidadPleBookDefinition {
  code: ContabilidadPleBookCode;
  name: string;
  description: string;
  sunatStructure: string;
  /** Solo para contribuyentes no obligados a SIRE. */
  replacedBySire?: boolean;
  /** Libro al cierre (3.x): periodo AAAAMMDD y oportunidad 01. */
  isClosingBook?: boolean;
}

export const CONTABILIDAD_PLE_BOOKS: ContabilidadPleBookDefinition[] = [
  {
    code: CONTABILIDAD_PLE_BOOK_CODE.LIBRO_DIARIO,
    name: 'Libro Diario',
    description: 'Asientos registrados del periodo, por línea (5.1)',
    sunatStructure: '5.1',
  },
  {
    code: CONTABILIDAD_PLE_BOOK_CODE.LIBRO_DIARIO_SIMPLIFICADO,
    name: 'Libro Diario de formato simplificado',
    description: 'Asientos del periodo en formato simplificado (5.2)',
    sunatStructure: '5.2',
  },
  {
    code: CONTABILIDAD_PLE_BOOK_CODE.PLAN_CUENTAS,
    name: 'Detalle del plan contable utilizado',
    description: 'Cuentas usadas en el Libro Diario (5.3)',
    sunatStructure: '5.3',
  },
  {
    code: CONTABILIDAD_PLE_BOOK_CODE.PLAN_CUENTAS_SIMPLIFICADO,
    name: 'Detalle del plan contable (diario simplificado)',
    description: 'Cuentas usadas en el Diario simplificado (5.4)',
    sunatStructure: '5.4',
  },
  {
    code: CONTABILIDAD_PLE_BOOK_CODE.LIBRO_MAYOR,
    name: 'Libro Mayor',
    description: 'Movimientos por cuenta (6.1)',
    sunatStructure: '6.1',
  },
  {
    code: CONTABILIDAD_PLE_BOOK_CODE.CAJA_BANCOS_EFECTIVO,
    name: 'Caja y Bancos — movimientos del efectivo',
    description: 'Movimientos de caja (1.1)',
    sunatStructure: '1.1',
  },
  {
    code: CONTABILIDAD_PLE_BOOK_CODE.CAJA_BANCOS_CUENTA_CORRIENTE,
    name: 'Caja y Bancos — movimientos de la cuenta corriente',
    description: 'Movimientos de cuentas bancarias (1.2)',
    sunatStructure: '1.2',
  },
  {
    code: CONTABILIDAD_PLE_BOOK_CODE.INVENTARIOS_BALANCES,
    name: 'Inventarios y Balances — Estado de situación financiera',
    description: 'Saldos por rubro al cierre del periodo (3.1)',
    sunatStructure: '3.1',
    isClosingBook: true,
  },
  {
    code: CONTABILIDAD_PLE_BOOK_CODE.INVENTARIO_PERMANENTE_VALORIZADO,
    name: 'Inventario permanente valorizado',
    description: 'Kardex valorizado por existencia (13.1)',
    sunatStructure: '13.1',
  },
  {
    code: CONTABILIDAD_PLE_BOOK_CODE.REGISTRO_VENTAS,
    name: 'Registro de Ventas e Ingresos',
    description: 'Solo si la empresa no está obligada a SIRE (14.1)',
    sunatStructure: '14.1',
    replacedBySire: true,
  },
  {
    code: CONTABILIDAD_PLE_BOOK_CODE.REGISTRO_COMPRAS,
    name: 'Registro de Compras',
    description: 'Solo si la empresa no está obligada a SIRE (8.1)',
    sunatStructure: '8.1',
    replacedBySire: true,
  },
];

export const CONTABILIDAD_PLE_BOOK_CODE_SET = new Set<string>(
  CONTABILIDAD_PLE_BOOKS.map((b) => b.code),
);

export function isValidPleBookCode(
  code: string,
): code is ContabilidadPleBookCode {
  return CONTABILIDAD_PLE_BOOK_CODE_SET.has(code);
}

/** Estado de la operación (columna final de cada formato PLE). */
export const CONTABILIDAD_PLE_STATUS = {
  /** Operación del periodo. */
  PERIOD: '1',
  /** Operación de un periodo anterior no anotada en su oportunidad. */
  PREVIOUS_NOT_RECORDED: '8',
  /** Ajuste o rectificación de una anotación de un periodo anterior. */
  ADJUSTMENT: '9',
} as const;

/** Tabla 10: tipo de comprobante. */
export const CONTABILIDAD_SUNAT_DOC_TYPE = {
  FACTURA: '01',
  RECIBO_HONORARIOS: '02',
  BOLETA: '03',
  CREDIT_NOTE: '07',
  DEBIT_NOTE: '08',
  OTRO: '00',
} as const;

/** Tabla 3: entidades financieras (las más usadas). Sin coincidencia → 99. */
export const CONTABILIDAD_PLE_BANK_CODES: { match: RegExp; code: string }[] = [
  { match: /\bbcp\b|cr[eé]dito/i, code: '02' },
  { match: /interbank/i, code: '03' },
  { match: /scotia/i, code: '09' },
  { match: /bbva|continental/i, code: '11' },
  { match: /naci[oó]n/i, code: '18' },
  { match: /banbif|interamericano/i, code: '38' },
  { match: /mibanco/i, code: '49' },
  { match: /falabella/i, code: '53' },
  { match: /ripley/i, code: '54' },
  { match: /azteca/i, code: '56' },
];
