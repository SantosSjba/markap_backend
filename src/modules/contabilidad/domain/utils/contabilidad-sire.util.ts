/**
 * SIRE — Registro de Ventas e Ingresos Electrónico (RVIE, libro 140400) y
 * Registro de Compras Electrónico (RCE, libro 080400).
 *
 * Fuentes: RS 112-2021/SUNAT y modificatorias (RS 040-2022, RS 138-2023).
 * - Nombre del archivo (35 caracteres, verificado): `LE` + RUC + AAAA + MM +
 *   `00` + libro(6) + CC(2) + O + I + M + `2` + NN.
 * - RCE: estructura del Anexo 11 (RS 040-2022) campos 1–37 (verificada).
 * - RVIE: estructura del Anexo 3 — campos 1–33 verificados contra el anexo de
 *   complemento (RS 138-2023); los campos 34–40 se marcan como inciertos y se
 *   envían vacíos.
 * - El CAR (campo 4) se envía vacío en el reemplazo: SUNAT lo completa.
 * - Separador `|` con `|` final (igual que el PLE): verificar con el PVSIRE.
 */
import {
  buildPleFileContent,
  formatPleLine,
  pleAmount,
  pleText,
  type PleFieldSpec,
  type PleRow,
} from './contabilidad-ple-layouts.util';

export const SIRE_BOOK = {
  RVIE: '140400',
  RCE: '080400',
} as const;

/** Código de oportunidad (CC). */
export const SIRE_OPPORTUNITY = {
  /** RCE: no domiciliados. */
  NON_DOMICILED: '00',
  ACCEPT: '01',
  REPLACE: '02',
  ADJUSTMENT: '03',
} as const;

export interface SireFileNameInput {
  ruc: string;
  year: number;
  month: number;
  book: 'RVIE' | 'RCE';
  opportunity: string;
  hasContent: boolean;
  currency?: 'PEN' | 'USD';
  /** Correlativo de ajustes posteriores (00–99). */
  correlative?: number;
  /** O: 1 operativa (por defecto), 0 baja de RUC, 2 cierre del libro. */
  operationsIndicator?: '0' | '1' | '2';
}

/** Nombre de 35 caracteres (sin la extensión). */
export function sireFileBaseName(input: SireFileNameInput): string {
  const mm = String(input.month).padStart(2, '0');
  const cc = input.opportunity.padStart(2, '0');
  const o = input.operationsIndicator ?? '1';
  const i = input.hasContent ? '1' : '0';
  const m = input.currency === 'USD' ? '2' : '1';
  const nn = String(input.correlative ?? 0).padStart(2, '0');
  const name = `LE${input.ruc}${input.year}${mm}00${SIRE_BOOK[input.book]}${cc}${o}${i}${m}2${nn}`;
  if (name.length !== 35) {
    throw new Error(
      `Nombre de archivo SIRE no válido (${name.length} caracteres): revise el RUC.`,
    );
  }
  return name;
}

export function sireFileName(input: SireFileNameInput): string {
  return `${sireFileBaseName(input)}.txt`;
}

/** CAR (tabla 7): RUC(11) + tipo(2) + serie(4) + número(10), con ceros a la izquierda. */
export function buildSireCar(
  issuerDoc: string,
  docType: string,
  series: string,
  number: string,
): string {
  const fit = (value: string, len: number) =>
    value.trim().padStart(len, '0').slice(-len);
  return `${fit(issuerDoc, 11)}${fit(docType, 2)}${fit(series, 4)}${fit(number, 10)}`;
}

const s = (
  key: string,
  label: string,
  type: PleFieldSpec['type'],
  maxLength?: number,
  required = false,
  uncertain = false,
): PleFieldSpec => ({ key, label, type, maxLength, required, uncertain });

/** RVIE: estructura del archivo de reemplazo / ajustes. */
export const SIRE_RVIE_FIELDS: PleFieldSpec[] = [
  s('ruc', 'RUC del generador', 'code', 11, true),
  s('legalName', 'Razón social del generador', 'text', 1500, true),
  s('period', 'Periodo (AAAAMM)', 'code', 6, true),
  s('car', 'CAR SUNAT (vacío: lo completa SUNAT)', 'code', 27),
  s('issueDate', 'Fecha de emisión', 'date', 10, true),
  s('dueDate', 'Fecha de vencimiento o pago', 'date', 10),
  s('docType', 'Tipo CP/Doc.', 'code', 2, true),
  s('series', 'Serie del CDP', 'code', 20, true),
  s('number', 'Nro CP o Doc. / Nro inicial (rango)', 'code', 20, true),
  s('numberEnd', 'Nro final (rango)', 'code', 20),
  s('customerDocType', 'Tipo doc. identidad del cliente', 'code', 1, true),
  s('customerDocNumber', 'Nro doc. identidad del cliente', 'code', 15, true),
  s(
    'customerName',
    'Apellidos y nombres / razón social del cliente',
    'text',
    1500,
    true,
  ),
  s('exportValue', 'Valor facturado exportación', 'amount'),
  s('taxableBase', 'BI gravada', 'amount'),
  s('taxableBaseDiscount', 'Descuento BI', 'amount'),
  s('igv', 'IGV / IPM', 'amount'),
  s('igvDiscount', 'Descuento IGV / IPM', 'amount'),
  s('exemptAmount', 'Monto exonerado', 'amount'),
  s('nonTaxableAmount', 'Monto inafecto', 'amount'),
  s('isc', 'ISC', 'amount'),
  s('ivapBase', 'BI gravada IVAP', 'amount'),
  s('ivap', 'IVAP', 'amount'),
  s('icbper', 'ICBPER', 'amount'),
  s('otherTaxes', 'Otros tributos / cargos', 'amount'),
  s('total', 'Total CP', 'amount', undefined, true),
  s('currency', 'Moneda', 'code', 3, true),
  s('exchangeRate', 'Tipo de cambio', 'rate'),
  s('modifiedDate', 'Fecha de emisión del documento modificado', 'date', 10),
  s('modifiedType', 'Tipo CP modificado', 'code', 2),
  s('modifiedSeries', 'Serie CP modificado', 'code', 20),
  s('modifiedNumber', 'Nro CP modificado', 'code', 20),
  s('projectId', 'ID proyecto operadores / partícipes', 'code', 15),
  s('noteType', 'Tipo de nota', 'code', 2, false, true),
  s('docStatus', 'Estado del comprobante', 'code', 1, false, true),
  s('fobValue', 'Valor FOB embarcado', 'text', 15, false, true),
  s(
    'freeOperationsValue',
    'Valor de operaciones gratuitas',
    'text',
    15,
    false,
    true,
  ),
  s('operationType', 'Tipo de operación', 'code', 4, false, true),
  s('damOrCp', 'DAM / CP', 'code', 20, false, true),
  s('freeField', 'Campos de libre utilización', 'text', 200, false, true),
];

/** RCE: Anexo 11 (RS 040-2022) — campos 1 a 37. */
export const SIRE_RCE_FIELDS: PleFieldSpec[] = [
  s('ruc', 'RUC del generador', 'code', 11, true),
  s('legalName', 'Razón social del generador', 'text', 1500, true),
  s('period', 'Periodo (AAAAMM)', 'code', 6, true),
  s('car', 'CAR SUNAT (vacío: lo completa SUNAT)', 'code', 27),
  s('issueDate', 'Fecha de emisión', 'date', 10, true),
  s('dueDate', 'Fecha Vcto/Pago', 'date', 10),
  s('docType', 'Tipo CP/Doc.', 'code', 2, true),
  s('series', 'Serie del CDP', 'code', 20),
  s('damYear', 'Año (DAM / DSI)', 'code', 4),
  s('number', 'Nro CP o Doc. / Nro inicial (rango)', 'code', 20, true),
  s('numberEnd', 'Nro final (rango)', 'code', 20),
  s('supplierDocType', 'Tipo doc. identidad del proveedor', 'code', 1, true),
  s('supplierDocNumber', 'Nro doc. identidad del proveedor', 'code', 15, true),
  s(
    'supplierName',
    'Apellidos y nombres / razón social del proveedor',
    'text',
    1500,
    true,
  ),
  s('baseDg', 'BI gravado DG', 'amount'),
  s('igvDg', 'IGV / IPM DG', 'amount'),
  s('baseDgng', 'BI gravado DGNG', 'amount'),
  s('igvDgng', 'IGV / IPM DGNG', 'amount'),
  s('baseDng', 'BI gravado DNG', 'amount'),
  s('igvDng', 'IGV / IPM DNG', 'amount'),
  s('nonTaxedValue', 'Valor adq. no gravadas', 'amount'),
  s('isc', 'ISC', 'amount'),
  s('icbper', 'ICBPER', 'amount'),
  s('otherTaxes', 'Otros tributos / cargos', 'amount'),
  s('total', 'Total CP', 'amount', undefined, true),
  s('currency', 'Moneda', 'code', 3, true),
  s('exchangeRate', 'Tipo de cambio', 'rate'),
  s('modifiedDate', 'Fecha de emisión del documento modificado', 'date', 10),
  s('modifiedType', 'Tipo CP modificado', 'code', 2),
  s('modifiedSeries', 'Serie CP modificado', 'code', 20),
  s('modifiedDamCode', 'Código DAM o DSI', 'code', 3),
  s('modifiedNumber', 'Nro CP modificado', 'code', 20),
  s('goodsClassification', 'Clasificación de bienes y servicios', 'code', 1),
  s('projectId', 'ID proyecto operadores / partícipes', 'code', 15),
  s('participationPercent', 'Porcentaje de participación', 'text', 6),
  s('imb', 'Impuesto materia de beneficio Ley 31053', 'text', 15),
  s('originalCar', 'CAR del CP a modificar', 'code', 27),
];

export function formatSireLine(layout: PleFieldSpec[], row: PleRow): string {
  return formatPleLine(layout, row);
}

export function buildSireFileContent(lines: string[]): string {
  return buildPleFileContent(lines);
}

// ------------------------------------------------------------------
// Propuesta SUNAT: lectura y comparación
// ------------------------------------------------------------------

export interface SireComparableRow {
  docType: string;
  series: string;
  number: string;
  counterpartyDoc: string;
  counterpartyName: string;
  issueDate: string | null;
  taxableBase: number;
  igv: number;
  total: number;
}

function normalizeHeader(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function toNumber(value: string | undefined): number {
  if (!value) return 0;
  const n = Number(value.replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : 0;
}

function toIsoDate(value: string | undefined): string | null {
  const v = (value ?? '').trim();
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
}

/** Normaliza el número del comprobante para comparar (sin ceros a la izquierda). */
export function normalizeDocNumber(value: string): string {
  const trimmed = value.trim().replace(/^0+(?=\d)/, '');
  return trimmed || '0';
}

export function sireRowKey(
  row: Pick<
    SireComparableRow,
    'docType' | 'series' | 'number' | 'counterpartyDoc'
  >,
  book: 'RVIE' | 'RCE',
): string {
  const series = row.series.trim().toUpperCase();
  const base = `${row.docType.trim().padStart(2, '0')}|${series}|${normalizeDocNumber(row.number)}`;
  // En compras el mismo número puede repetirse entre proveedores.
  return book === 'RCE' ? `${base}|${row.counterpartyDoc.trim()}` : base;
}

/**
 * Lee el TXT de la propuesta descargada de SUNAT (separado por `|`). Si la
 * primera línea es cabecera, ubica las columnas por nombre; si no, usa las
 * posiciones del layout de reemplazo.
 */
export function parseSireProposal(
  content: string,
  book: 'RVIE' | 'RCE',
): SireComparableRow[] {
  const lines = content
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) return [];
  const split = (line: string) => {
    const parts = line.split('|');
    if (parts.length && parts[parts.length - 1] === '') parts.pop();
    return parts;
  };
  const first = split(lines[0]);
  const hasHeader = !/^\d{11}$/.test((first[0] ?? '').trim());
  const headers = hasHeader ? first.map(normalizeHeader) : [];
  const find = (predicate: (h: string) => boolean, fallback: number) => {
    const idx = headers.findIndex(predicate);
    return idx >= 0 ? idx : fallback;
  };
  const layout = book === 'RVIE' ? SIRE_RVIE_FIELDS : SIRE_RCE_FIELDS;
  const pos = (key: string) => layout.findIndex((f) => f.key === key);

  const col = {
    issueDate: find((h) => h.startsWith('fecha de emision'), pos('issueDate')),
    docType: find((h) => h.startsWith('tipo cp'), pos('docType')),
    series: find((h) => h.startsWith('serie'), pos('series')),
    number: find(
      (h) => h.startsWith('nro cp') || h.startsWith('nro inicial'),
      pos('number'),
    ),
    counterpartyDoc: find(
      (h) => h === 'nro doc identidad' || h.startsWith('nro doc identidad'),
      book === 'RVIE' ? pos('customerDocNumber') : pos('supplierDocNumber'),
    ),
    counterpartyName: find(
      (h) => h.startsWith('apellidos'),
      book === 'RVIE' ? pos('customerName') : pos('supplierName'),
    ),
    base: find(
      (h) =>
        book === 'RVIE'
          ? h === 'bi gravada' || h.startsWith('bi gravada')
          : h === 'bi gravado dg' || h.startsWith('bi gravado dg'),
      book === 'RVIE' ? pos('taxableBase') : pos('baseDg'),
    ),
    igv: find(
      (h) => (book === 'RVIE' ? h === 'igv ipm' : h === 'igv ipm dg'),
      book === 'RVIE' ? pos('igv') : pos('igvDg'),
    ),
    total: find((h) => h === 'total cp', pos('total')),
  };

  return lines.slice(hasHeader ? 1 : 0).map((line) => {
    const c = split(line);
    return {
      docType: (c[col.docType] ?? '').trim(),
      series: (c[col.series] ?? '').trim(),
      number: (c[col.number] ?? '').trim(),
      counterpartyDoc: (c[col.counterpartyDoc] ?? '').trim(),
      counterpartyName: (c[col.counterpartyName] ?? '').trim(),
      issueDate: toIsoDate(c[col.issueDate]),
      taxableBase: toNumber(c[col.base]),
      igv: toNumber(c[col.igv]),
      total: toNumber(c[col.total]),
    };
  });
}

export interface SireDifference {
  key: string;
  docType: string;
  series: string;
  number: string;
  counterpartyDoc: string;
  counterpartyName: string;
  field?: 'taxableBase' | 'igv' | 'total';
  proposal?: string;
  app?: string;
  difference?: string;
}

export interface SireComparisonReport {
  book: 'RVIE' | 'RCE';
  proposalCount: number;
  appCount: number;
  matchedCount: number;
  onlyInProposal: SireDifference[];
  onlyInApp: SireDifference[];
  amountMismatches: SireDifference[];
  totals: {
    proposal: { taxableBase: string; igv: string; total: string };
    app: { taxableBase: string; igv: string; total: string };
  };
}

function sumRows(rows: SireComparableRow[]) {
  return {
    taxableBase: pleAmount(rows.reduce((a, r) => a + r.taxableBase, 0)),
    igv: pleAmount(rows.reduce((a, r) => a + r.igv, 0)),
    total: pleAmount(rows.reduce((a, r) => a + r.total, 0)),
  };
}

/** Compara la propuesta SUNAT contra los registros de la aplicación (tolerancia S/ 0.01). */
export function compareSireProposal(
  book: 'RVIE' | 'RCE',
  proposal: SireComparableRow[],
  app: SireComparableRow[],
  tolerance = 0.01,
): SireComparisonReport {
  const toDiff = (row: SireComparableRow): SireDifference => ({
    key: sireRowKey(row, book),
    docType: row.docType,
    series: row.series,
    number: row.number,
    counterpartyDoc: row.counterpartyDoc,
    counterpartyName: pleText(row.counterpartyName),
  });
  const appMap = new Map(app.map((r) => [sireRowKey(r, book), r]));
  const proposalKeys = new Set<string>();
  const onlyInProposal: SireDifference[] = [];
  const amountMismatches: SireDifference[] = [];
  let matched = 0;
  for (const p of proposal) {
    const key = sireRowKey(p, book);
    proposalKeys.add(key);
    const a = appMap.get(key);
    if (!a) {
      onlyInProposal.push(toDiff(p));
      continue;
    }
    matched += 1;
    for (const field of ['taxableBase', 'igv', 'total'] as const) {
      const diff = Math.round((p[field] - a[field]) * 100) / 100;
      if (Math.abs(diff) > tolerance) {
        amountMismatches.push({
          ...toDiff(p),
          field,
          proposal: pleAmount(p[field]),
          app: pleAmount(a[field]),
          difference: pleAmount(diff),
        });
      }
    }
  }
  const onlyInApp = app
    .filter((r) => !proposalKeys.has(sireRowKey(r, book)))
    .map(toDiff);
  return {
    book,
    proposalCount: proposal.length,
    appCount: app.length,
    matchedCount: matched,
    onlyInProposal,
    onlyInApp,
    amountMismatches,
    totals: { proposal: sumRows(proposal), app: sumRows(app) },
  };
}
