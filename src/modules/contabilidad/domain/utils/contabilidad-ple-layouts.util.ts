/**
 * Estructuras oficiales de los libros electrónicos PLE (RS 286-2009/SUNAT y
 * modificatorias; programa PLE 5.2.0.7). Cada formato se define como una lista
 * tipada de campos en el orden oficial. Reglas comunes:
 * - campos separados por `|` y la línea termina con `|`;
 * - cada línea termina en CRLF; sin línea de cabecera;
 * - periodo `AAAAMM00` (libros mensuales) o `AAAAMMDD` (3.x al cierre);
 * - importes con punto decimal y 2 decimales, sin separador de miles;
 * - fechas `dd/mm/aaaa`;
 * - estado de la operación con código SUNAT (1, 8, 9…).
 *
 * Campos marcados con `uncertain: true` se implementaron según la mejor
 * información disponible y deben verificarse contra el anexo oficial vigente.
 */

export type PleFieldType =
  | 'text'
  | 'code'
  | 'period'
  | 'date'
  | 'amount'
  | 'quantity'
  | 'rate'
  | 'int';

export interface PleFieldSpec {
  key: string;
  label: string;
  type: PleFieldType;
  maxLength?: number;
  required?: boolean;
  uncertain?: boolean;
}

export type PleRow = Record<string, string | number | null | undefined>;

const f = (
  key: string,
  label: string,
  type: PleFieldType,
  maxLength?: number,
  required = false,
  uncertain = false,
): PleFieldSpec => ({ key, label, type, maxLength, required, uncertain });

/** Campos 1–3 comunes a casi todos los formatos. */
const HEAD: PleFieldSpec[] = [
  f('period', 'Periodo', 'period', 8, true),
  f('cuo', 'Código Único de la Operación (CUO)', 'code', 40, true),
  f(
    'correlative',
    'Correlativo del asiento (A/M/C + número)',
    'code',
    10,
    true,
  ),
];

/** 5.1 Libro Diario / 5.2 Diario de formato simplificado / 6.1 Libro Mayor (21 campos). */
const DIARIO_FIELDS: PleFieldSpec[] = [
  ...HEAD,
  f('accountCode', 'Código de la cuenta contable', 'code', 24, true),
  f('operatingUnit', 'Código de la unidad de operación', 'code', 24),
  f('costCenter', 'Código del centro de costos', 'code', 24),
  f('currency', 'Tipo de moneda de origen (tabla 4)', 'code', 3, true),
  f(
    'issuerDocType',
    'Tipo de documento de identidad del emisor (tabla 2)',
    'code',
    1,
  ),
  f(
    'issuerDocNumber',
    'Número de documento de identidad del emisor',
    'code',
    15,
  ),
  f('voucherType', 'Tipo de comprobante (tabla 10)', 'code', 2),
  f('voucherSeries', 'Número de serie del comprobante', 'code', 20),
  f('voucherNumber', 'Número del comprobante', 'code', 20),
  f('accountingDate', 'Fecha contable', 'date', 10),
  f('dueDate', 'Fecha de vencimiento', 'date', 10),
  f('operationDate', 'Fecha de la operación o emisión', 'date', 10, true),
  f('description', 'Glosa o descripción de la operación', 'text', 200, true),
  f('referenceDescription', 'Glosa referencial', 'text', 200),
  f('debit', 'Movimientos del Debe', 'amount', undefined, true),
  f('credit', 'Movimientos del Haber', 'amount', undefined, true),
  f(
    'structuredRef',
    'Dato estructurado (libro&CUO&correlativo o CAR)',
    'text',
    92,
  ),
  f('status', 'Indicador del estado de la operación', 'code', 1, true),
];

/** 5.3 / 5.4 Detalle del plan contable utilizado (8 campos). */
const PLAN_FIELDS: PleFieldSpec[] = [
  f('period', 'Periodo', 'period', 8, true),
  f(
    'accountCode',
    'Código de la cuenta contable desagregada',
    'code',
    24,
    true,
  ),
  f('accountName', 'Descripción de la cuenta contable', 'text', 100, true),
  f(
    'chartCode',
    'Código del plan de cuentas (tabla 17: 01 PCGE)',
    'code',
    2,
    true,
  ),
  f('chartName', 'Descripción del plan de cuentas (solo si es 99)', 'text', 60),
  f('corporateAccountCode', 'Código de la cuenta corporativa', 'code', 24),
  f(
    'corporateAccountName',
    'Descripción de la cuenta corporativa',
    'text',
    100,
  ),
  f('status', 'Indicador del estado de la operación', 'code', 1, true),
];

/** 1.1 Caja y Bancos — movimientos del efectivo (19 campos). */
const CAJA_FIELDS: PleFieldSpec[] = [
  ...HEAD,
  f('accountCode', 'Código de la cuenta contable', 'code', 24, true),
  f('operatingUnit', 'Código de la unidad de operación', 'code', 24),
  f('costCenter', 'Código del centro de costos', 'code', 24),
  f('currency', 'Tipo de moneda de origen (tabla 4)', 'code', 3, true),
  f('voucherType', 'Tipo de comprobante (tabla 10)', 'code', 2),
  f('voucherSeries', 'Número de serie del comprobante', 'code', 20),
  f('voucherNumber', 'Número del comprobante', 'code', 20),
  f('accountingDate', 'Fecha contable', 'date', 10),
  f('dueDate', 'Fecha de vencimiento', 'date', 10),
  f('operationDate', 'Fecha de la operación', 'date', 10, true),
  f('description', 'Glosa o descripción de la operación', 'text', 200, true),
  f('referenceDescription', 'Glosa referencial', 'text', 200),
  f('debit', 'Movimientos del Debe', 'amount', undefined, true),
  f('credit', 'Movimientos del Haber', 'amount', undefined, true),
  f('structuredRef', 'Dato estructurado', 'text', 92),
  f('status', 'Indicador del estado de la operación', 'code', 1, true),
].map((field) => ({ ...field, uncertain: true }));

/** 1.2 Caja y Bancos — movimientos de la cuenta corriente (15 campos). */
const BANCOS_FIELDS: PleFieldSpec[] = [
  ...HEAD,
  f('bankCode', 'Código de la entidad financiera (tabla 3)', 'code', 2, true),
  f('bankAccountNumber', 'Código de la cuenta bancaria', 'code', 30, true),
  f('operationDate', 'Fecha de la operación', 'date', 10, true),
  f('paymentMeans', 'Medio de pago (tabla 1)', 'code', 3, true, true),
  f('description', 'Descripción de la operación bancaria', 'text', 100, true),
  f(
    'counterpartyDocType',
    'Tipo de documento del girador/beneficiario (tabla 2)',
    'code',
    1,
  ),
  f(
    'counterpartyDocNumber',
    'Número de documento del girador/beneficiario',
    'code',
    15,
  ),
  f('counterpartyName', 'Apellidos y nombres o razón social', 'text', 100),
  f('transactionNumber', 'Número de transacción bancaria', 'code', 20),
  f('debit', 'Parte deudora (ingresos)', 'amount', undefined, true),
  f('credit', 'Parte acreedora (egresos)', 'amount', undefined, true),
  f('status', 'Indicador del estado de la operación', 'code', 1, true),
];

/** 3.1 Inventarios y Balances — Estado de situación financiera (5 campos). */
const BALANCE_FIELDS: PleFieldSpec[] = [
  f('period', 'Periodo (AAAAMMDD)', 'period', 8, true),
  f('catalogCode', 'Código del catálogo (tabla 34)', 'code', 2, true, true),
  f(
    'itemCode',
    'Código del rubro del estado financiero',
    'code',
    8,
    true,
    true,
  ),
  f('balance', 'Saldo del rubro contable', 'amount', undefined, true),
  f('status', 'Indicador del estado de la operación', 'code', 1, true),
];

/** 13.1 Inventario permanente valorizado — detalle (27 campos). */
const INVENTORY_FIELDS: PleFieldSpec[] = [
  ...HEAD,
  f('establishmentCode', 'Código de establecimiento anexo', 'code', 7, true),
  f('catalogCode', 'Código del catálogo utilizado (tabla 13)', 'code', 1, true),
  f('stockType', 'Tipo de existencia (tabla 5)', 'code', 2, true),
  f('itemCode', 'Código propio de la existencia', 'code', 24, true),
  f('osceCatalogCode', 'Código del catálogo OSCE', 'code', 1, false, true),
  f('osceItemCode', 'Código de existencia OSCE', 'code', 16, false, true),
  f('documentDate', 'Fecha de emisión del documento', 'date', 10, true),
  f('documentType', 'Tipo de documento (tabla 10)', 'code', 2, true),
  f('documentSeries', 'Serie del documento', 'code', 20),
  f('documentNumber', 'Número del documento', 'code', 20, true),
  f('operationType', 'Tipo de operación (tabla 12)', 'code', 2, true),
  f('itemDescription', 'Descripción de la existencia', 'text', 80, true),
  f('unitCode', 'Código de unidad de medida (tabla 6)', 'code', 3, true),
  f(
    'valuationMethod',
    'Método de valuación (1 promedio, 2 PEPS, 3 específico)',
    'code',
    1,
    true,
  ),
  f(
    'qtyIn',
    'Cantidad de unidades físicas ingresadas',
    'quantity',
    undefined,
    true,
  ),
  f(
    'unitCostIn',
    'Costo unitario del bien ingresado',
    'quantity',
    undefined,
    true,
  ),
  f('totalCostIn', 'Costo total del bien ingresado', 'amount', undefined, true),
  f(
    'qtyOut',
    'Cantidad de unidades físicas retiradas',
    'quantity',
    undefined,
    true,
  ),
  f(
    'unitCostOut',
    'Costo unitario del bien retirado',
    'quantity',
    undefined,
    true,
  ),
  f('totalCostOut', 'Costo total del bien retirado', 'amount', undefined, true),
  f(
    'qtyBalance',
    'Cantidad de unidades físicas del saldo final',
    'quantity',
    undefined,
    true,
  ),
  f(
    'unitCostBalance',
    'Costo unitario del saldo final',
    'quantity',
    undefined,
    true,
  ),
  f(
    'totalCostBalance',
    'Costo total del saldo final',
    'amount',
    undefined,
    true,
  ),
  f('status', 'Indicador del estado de la operación', 'code', 1, true),
];

/**
 * 14.1 Registro de Ventas e Ingresos (35 campos). Solo para contribuyentes NO
 * obligados a SIRE. Estructura referencial: verificar contra el anexo vigente.
 */
const VENTAS_FIELDS: PleFieldSpec[] = [
  ...HEAD,
  f('issueDate', 'Fecha de emisión', 'date', 10, true),
  f('dueDate', 'Fecha de vencimiento o pago', 'date', 10),
  f('voucherType', 'Tipo de comprobante (tabla 10)', 'code', 2, true),
  f('voucherSeries', 'Serie del comprobante', 'code', 20, true),
  f('voucherNumber', 'Número del comprobante', 'code', 20, true),
  f('voucherNumberEnd', 'Número final (operaciones consolidadas)', 'code', 20),
  f(
    'customerDocType',
    'Tipo de documento de identidad del cliente',
    'code',
    1,
    true,
  ),
  f(
    'customerDocNumber',
    'Número de documento de identidad del cliente',
    'code',
    15,
    true,
  ),
  f(
    'customerName',
    'Apellidos y nombres o razón social del cliente',
    'text',
    100,
    true,
  ),
  f(
    'exportValue',
    'Valor facturado de la exportación',
    'amount',
    undefined,
    true,
  ),
  f(
    'taxableBase',
    'Base imponible de la operación gravada',
    'amount',
    undefined,
    true,
  ),
  f(
    'taxableBaseDiscount',
    'Descuento de la base imponible',
    'amount',
    undefined,
    true,
  ),
  f('igv', 'IGV y/o IPM', 'amount', undefined, true),
  f('igvDiscount', 'Descuento del IGV y/o IPM', 'amount', undefined, true),
  f(
    'exemptAmount',
    'Importe total de la operación exonerada',
    'amount',
    undefined,
    true,
  ),
  f(
    'nonTaxableAmount',
    'Importe total de la operación inafecta',
    'amount',
    undefined,
    true,
  ),
  f('isc', 'Impuesto selectivo al consumo', 'amount', undefined, true),
  f('ivapBase', 'Base imponible arroz pilado', 'amount', undefined, true),
  f(
    'ivap',
    'Impuesto a las ventas del arroz pilado',
    'amount',
    undefined,
    true,
  ),
  f(
    'icbper',
    'Impuesto al consumo de bolsas de plástico',
    'amount',
    undefined,
    true,
  ),
  f(
    'otherTaxes',
    'Otros conceptos, tributos y cargos',
    'amount',
    undefined,
    true,
  ),
  f('total', 'Importe total del comprobante', 'amount', undefined, true),
  f('currency', 'Código de la moneda (tabla 4)', 'code', 3, true),
  f('exchangeRate', 'Tipo de cambio', 'rate', undefined, true),
  f('modifiedDate', 'Fecha de emisión del comprobante modificado', 'date', 10),
  f('modifiedType', 'Tipo del comprobante modificado', 'code', 2),
  f('modifiedSeries', 'Serie del comprobante modificado', 'code', 20),
  f('modifiedNumber', 'Número del comprobante modificado', 'code', 20),
  f(
    'contractId',
    'Identificación del contrato (sociedades irregulares)',
    'code',
    12,
  ),
  f('error1', 'Error tipo 1: inconsistencia en el tipo de cambio', 'code', 1),
  f(
    'paymentMeansIndicator',
    'Indicador de comprobantes cancelados con medios de pago',
    'code',
    1,
  ),
  f(
    'status',
    'Estado que identifica la oportunidad de la anotación',
    'code',
    1,
    true,
  ),
].map((field) => ({ ...field, uncertain: true }));

/**
 * 8.1 Registro de Compras (42 campos). Solo para contribuyentes NO obligados a
 * SIRE. Estructura referencial: verificar contra el anexo vigente.
 */
const COMPRAS_FIELDS: PleFieldSpec[] = [
  ...HEAD,
  f('issueDate', 'Fecha de emisión', 'date', 10, true),
  f('dueDate', 'Fecha de vencimiento o pago', 'date', 10),
  f('voucherType', 'Tipo de comprobante (tabla 10)', 'code', 2, true),
  f('voucherSeries', 'Serie del comprobante', 'code', 20),
  f('damYear', 'Año de emisión de la DUA o DSI', 'code', 4),
  f('voucherNumber', 'Número del comprobante', 'code', 20, true),
  f('voucherNumberEnd', 'Número final (operaciones consolidadas)', 'code', 20),
  f(
    'supplierDocType',
    'Tipo de documento de identidad del proveedor',
    'code',
    1,
    true,
  ),
  f(
    'supplierDocNumber',
    'Número de documento de identidad del proveedor',
    'code',
    15,
    true,
  ),
  f(
    'supplierName',
    'Apellidos y nombres o razón social del proveedor',
    'text',
    100,
    true,
  ),
  f(
    'baseDg',
    'Base imponible destinada a operaciones gravadas',
    'amount',
    undefined,
    true,
  ),
  f('igvDg', 'IGV/IPM de adquisiciones gravadas', 'amount', undefined, true),
  f(
    'baseDgng',
    'Base imponible destinada a gravadas y no gravadas',
    'amount',
    undefined,
    true,
  ),
  f('igvDgng', 'IGV/IPM (gravadas y no gravadas)', 'amount', undefined, true),
  f(
    'baseDng',
    'Base imponible destinada a no gravadas',
    'amount',
    undefined,
    true,
  ),
  f('igvDng', 'IGV/IPM (no gravadas)', 'amount', undefined, true),
  f(
    'nonTaxedValue',
    'Valor de las adquisiciones no gravadas',
    'amount',
    undefined,
    true,
  ),
  f('isc', 'Impuesto selectivo al consumo', 'amount', undefined, true),
  f(
    'icbper',
    'Impuesto al consumo de bolsas de plástico',
    'amount',
    undefined,
    true,
  ),
  f(
    'otherTaxes',
    'Otros conceptos, tributos y cargos',
    'amount',
    undefined,
    true,
  ),
  f('total', 'Importe total de las adquisiciones', 'amount', undefined, true),
  f('currency', 'Código de la moneda (tabla 4)', 'code', 3, true),
  f('exchangeRate', 'Tipo de cambio', 'rate', undefined, true),
  f('modifiedDate', 'Fecha de emisión del comprobante modificado', 'date', 10),
  f('modifiedType', 'Tipo del comprobante modificado', 'code', 2),
  f('modifiedSeries', 'Serie del comprobante modificado', 'code', 20),
  f('modifiedDamCode', 'Código de la dependencia aduanera', 'code', 3),
  f('modifiedNumber', 'Número del comprobante modificado', 'code', 20),
  f('detractionDate', 'Fecha de la constancia de detracción', 'date', 10),
  f('detractionNumber', 'Número de la constancia de detracción', 'code', 24),
  f('retentionMark', 'Marca de comprobante sujeto a retención', 'code', 1),
  f(
    'goodsClassification',
    'Clasificación de bienes y servicios (tabla 30)',
    'code',
    1,
  ),
  f('contractId', 'Identificación del contrato', 'code', 12),
  f('error1', 'Error tipo 1', 'code', 1),
  f('error2', 'Error tipo 2', 'code', 1),
  f('error3', 'Error tipo 3', 'code', 1),
  f('error4', 'Error tipo 4', 'code', 1),
  f('paymentMeansIndicator', 'Indicador de medios de pago', 'code', 1),
  f(
    'status',
    'Estado que identifica la oportunidad de la anotación',
    'code',
    1,
    true,
  ),
].map((field) => ({ ...field, uncertain: true }));

export const PLE_LAYOUTS: Record<string, PleFieldSpec[]> = {
  '010100': CAJA_FIELDS,
  '010200': BANCOS_FIELDS,
  '030100': BALANCE_FIELDS,
  '050100': DIARIO_FIELDS,
  '050200': DIARIO_FIELDS,
  '050300': PLAN_FIELDS,
  '050400': PLAN_FIELDS,
  '060100': DIARIO_FIELDS,
  '080100': COMPRAS_FIELDS,
  '130100': INVENTORY_FIELDS,
  '140100': VENTAS_FIELDS,
};

// ------------------------------------------------------------------
// Formateo
// ------------------------------------------------------------------

export function pleText(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/[|\r\n\t]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** AAAA-MM-DD → dd/mm/aaaa */
export function pleDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-');
  if (!y || !m || !d) return '';
  return `${d}/${m}/${y}`;
}

export function pleAmount(value: string | number | null | undefined): string {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) return '0.00';
  return (Math.round(n * 100) / 100).toFixed(2);
}

/** Periodo de libros mensuales: AAAAMM00. */
export function plePeriod(year: number, month: number): string {
  return `${year}${String(month).padStart(2, '0')}00`;
}

/** Periodo de libros al cierre (3.x): AAAAMMDD con el último día del mes. */
export function pleClosingPeriod(year: number, month: number): string {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}${String(month).padStart(2, '0')}${String(last).padStart(2, '0')}`;
}

function formatField(spec: PleFieldSpec, value: PleRow[string]): string {
  switch (spec.type) {
    case 'amount':
      return pleAmount(value);
    case 'quantity': {
      // Hasta 8 decimales, mínimo 2 (cantidades y costos unitarios).
      const n = Number(value ?? 0);
      if (!Number.isFinite(n)) return '0.00';
      const [int, dec = ''] = n.toFixed(8).split('.');
      const trimmed = dec.replace(/0+$/, '').padEnd(2, '0');
      return `${int}.${trimmed}`;
    }
    case 'rate': {
      if (value === null || value === undefined || value === '') return '';
      const n = Number(value);
      return Number.isFinite(n) ? n.toFixed(3) : '';
    }
    case 'date': {
      const text = pleText(value);
      return /^\d{4}-\d{2}-\d{2}/.test(text) ? pleDate(text) : text;
    }
    default: {
      const text = pleText(value);
      return spec.maxLength ? text.slice(0, spec.maxLength) : text;
    }
  }
}

/** Línea PLE: campos en orden oficial separados por `|` y `|` final. */
export function formatPleLine(layout: PleFieldSpec[], row: PleRow): string {
  return `${layout.map((spec) => formatField(spec, row[spec.key])).join('|')}|`;
}

/** Contenido del archivo: cada línea termina en CRLF; libro vacío → cadena vacía. */
export function buildPleFileContent(lines: string[]): string {
  return lines.map((line) => `${line}\r\n`).join('');
}

export interface PleLayoutIssue {
  field: string;
  message: string;
}

/** Valida obligatorios y longitudes antes de formatear. */
export function validatePleRow(
  layout: PleFieldSpec[],
  row: PleRow,
): PleLayoutIssue[] {
  const issues: PleLayoutIssue[] = [];
  for (const spec of layout) {
    const raw = row[spec.key];
    const text = pleText(raw);
    if (spec.required && text === '' && spec.type !== 'amount') {
      issues.push({ field: spec.key, message: `${spec.label} es obligatorio` });
    }
    if (
      spec.maxLength &&
      (spec.type === 'code' || spec.type === 'period') &&
      text.length > spec.maxLength
    ) {
      issues.push({
        field: spec.key,
        message: `${spec.label} excede ${spec.maxLength} caracteres`,
      });
    }
  }
  return issues;
}

// ------------------------------------------------------------------
// Nombre del archivo
// ------------------------------------------------------------------

export interface PleFileNameInput {
  ruc: string;
  year: number;
  /** 0 para libros anuales. */
  month: number;
  /** 0 en libros mensuales; día del cierre en 3.x. */
  day?: number;
  bookCode: string;
  /** Código de oportunidad (2): 00 mensual; 3.x: 01 al 31/12, 02 disolución, 03 inicio, 04 reorganización… */
  opportunity?: string;
  /** O: 1 empresa operativa, 0 cierre o baja de RUC, 2 cierre del libro. */
  operationsIndicator?: '0' | '1' | '2';
  /** I: 1 con información, 0 sin información. */
  hasContent: boolean;
  /** M: 1 soles, 2 dólares. */
  currency?: 'PEN' | 'USD';
}

/** `LE` + RUC + AAAA + MM + DD + libro(6) + oportunidad(2) + O + I + M + G(1) + `.txt` */
export function pleFileName(input: PleFileNameInput): string {
  const mm = String(input.month).padStart(2, '0');
  const dd = String(input.day ?? 0).padStart(2, '0');
  const opportunity = (input.opportunity ?? '00').padStart(2, '0');
  const o = input.operationsIndicator ?? '1';
  const i = input.hasContent ? '1' : '0';
  const m = input.currency === 'USD' ? '2' : '1';
  return `LE${input.ruc}${input.year}${mm}${dd}${input.bookCode}${opportunity}${o}${i}${m}1.txt`;
}

// ------------------------------------------------------------------
// Libros obligatorios
// ------------------------------------------------------------------

export interface PleMandatoryBooksInput {
  regime: string;
  /** Ingresos brutos del ejercicio anterior (S/). Nulo = desconocido → tramo mínimo. */
  previousYearIncome: number | null;
  uit: number;
  sireObligated: boolean;
}

export interface PleMandatoryBooksResult {
  incomeInUit: number | null;
  bracket: string;
  /** Libros PLE obligatorios. */
  pleBooks: string[];
  /** Registros que se llevan en SIRE (RVIE 140400 / RCE 080400). */
  sireBooks: string[];
  notes: string[];
}

/**
 * Libros obligatorios según ingresos del año anterior (en UIT) y régimen
 * (art. 65 LIR y RS 234-2006/SUNAT):
 * - RER: solo Registro de Ventas y Registro de Compras.
 * - ≤ 300 UIT: RV, RC y Libro Diario de formato simplificado.
 * - > 300 y ≤ 500 UIT: RV, RC, Libro Diario y Libro Mayor.
 * - > 500 y ≤ 1,700 UIT: además Libro de Inventarios y Balances.
 * - > 1,700 UIT: contabilidad completa (incluye Caja y Bancos).
 * - > 1,500 UIT: Inventario permanente valorizado (13.1).
 * Con SIRE, RV/RC se llevan como RVIE/RCE y no se generan 14.1 / 8.1.
 */
export function pleMandatoryBooks(
  input: PleMandatoryBooksInput,
): PleMandatoryBooksResult {
  const incomeInUit =
    input.previousYearIncome !== null && input.uit > 0
      ? Math.round((input.previousYearIncome / input.uit) * 100) / 100
      : null;
  const u = incomeInUit ?? 0;
  const registers = input.sireObligated ? [] : ['140100', '080100'];
  const sireBooks = input.sireObligated ? ['140400', '080400'] : [];
  const notes: string[] = [];
  if (incomeInUit === null) {
    notes.push(
      'Registre los ingresos del ejercicio anterior en Configuración para calcular el tramo exacto.',
    );
  }

  if ((input.regime ?? '').toUpperCase() === 'RER') {
    return {
      incomeInUit,
      bracket: 'RER',
      pleBooks: registers,
      sireBooks,
      notes,
    };
  }

  let bracket: string;
  let books: string[];
  if (u <= 300) {
    bracket = 'HASTA_300_UIT';
    books = ['050200', '050400'];
  } else if (u <= 500) {
    bracket = 'DE_300_A_500_UIT';
    books = ['050100', '050300', '060100'];
  } else if (u <= 1700) {
    bracket = 'DE_500_A_1700_UIT';
    books = ['050100', '050300', '060100', '030100'];
  } else {
    bracket = 'MAS_DE_1700_UIT';
    books = ['010100', '010200', '030100', '050100', '050300', '060100'];
  }
  if (u > 1500) books.push('130100');
  return {
    incomeInUit,
    bracket,
    pleBooks: [...registers, ...books].sort(),
    sireBooks,
    notes,
  };
}
