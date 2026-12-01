import type {
  CpeProviderSendOutput,
  CpeProviderStructuredDocument,
  CpeProviderVoidedDocument,
} from '../../../application/ports/contabilidad-cpe-provider.port';
import {
  computeCpeTotals,
  type CpeLine,
} from '../../../domain/utils/contabilidad-cpe-ubl.util';

/**
 * Traducción entre el comprobante de MARKAP y la API JSON v1 de Nubefact
 * («NUBEFACT API JSON v1»): una sola URL por cuenta (RUTA) y el encabezado
 * `Authorization: Token token="…"`. Nubefact arma, firma y envía el XML a
 * SUNAT/OSE; aquí solo se mapean campos y respuestas (funciones puras).
 */

export const NUBEFACT_OPERATION = {
  GENERAR_COMPROBANTE: 'generar_comprobante',
  CONSULTAR_COMPROBANTE: 'consultar_comprobante',
  GENERAR_ANULACION: 'generar_anulacion',
  CONSULTAR_ANULACION: 'consultar_anulacion',
} as const;

/** Catálogo 01 SUNAT → tipo_de_comprobante Nubefact. */
export const NUBEFACT_TIPO_COMPROBANTE: Record<string, number> = {
  '01': 1, // factura
  '03': 2, // boleta
  '07': 3, // nota de crédito
  '08': 4, // nota de débito
};

/** Moneda Nubefact: 1 soles, 2 dólares, 3 euros. */
export const NUBEFACT_MONEDA: Record<string, number> = {
  PEN: 1,
  USD: 2,
  EUR: 3,
};

/** Afectación (catálogo 07) → tipo_de_igv Nubefact (operación onerosa). */
export const NUBEFACT_TIPO_IGV: Record<string, number> = {
  TAXABLE: 1, // 10 Gravado - Operación Onerosa
  EXEMPT: 8, // 20 Exonerado - Operación Onerosa
  NON_TAXABLE: 9, // 30 Inafecto - Operación Onerosa
  EXPORT: 16, // 40 Exportación
};

/** Catálogo 51 → sunat_transaction Nubefact. */
export const NUBEFACT_SUNAT_TRANSACTION: Record<string, number> = {
  '0101': 1, // venta interna
  '0200': 2, // exportación
  '1001': 30, // operación sujeta a detracción
};

/**
 * Tabla 2 / catálogo 06 → cliente_tipo_de_documento. «0» en MARKAP significa
 * «varios» (boletas sin documento), que en Nubefact es «-».
 */
export function nubefactClienteTipoDocumento(catalog06: string): string {
  const code = (catalog06 ?? '').trim().toUpperCase();
  if (!code || code === '0' || code === '-') return '-';
  return code;
}

/** AAAA-MM-DD → DD-MM-AAAA (formato de fecha de Nubefact). */
export function nubefactDate(isoDate: string): string {
  const [y, m, d] = isoDate.slice(0, 10).split('-');
  return `${d}-${m}-${y}`;
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const round3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;

/** Número sin ceros a la izquierda (Nubefact lo recibe numérico). */
export function nubefactNumero(number: string): number {
  const n = Number.parseInt(number.replace(/\D/g, ''), 10);
  if (!Number.isFinite(n) || n <= 0) {
    throw new Error(`Número de comprobante no válido para Nubefact: ${number}`);
  }
  return n;
}

export interface NubefactItem {
  unidad_de_medida: string;
  codigo: string;
  codigo_producto_sunat: string;
  descripcion: string;
  cantidad: number;
  valor_unitario: number;
  precio_unitario: number;
  descuento: string;
  subtotal: number;
  tipo_de_igv: number;
  igv: number;
  total: number;
  anticipo_regularizacion: boolean;
  anticipo_documento_serie: string;
  anticipo_documento_numero: string;
}

export type NubefactComprobanteRequest = Record<string, unknown> & {
  operacion: string;
  tipo_de_comprobante: number;
  serie: string;
  numero: number;
  items: NubefactItem[];
};

function mapItem(line: CpeLine, igvPercent: number): NubefactItem {
  const subtotal = round2(line.quantity * line.unitValue);
  const rate = line.affectation === 'TAXABLE' ? igvPercent : 0;
  const igv = round2((subtotal * rate) / 100);
  const total = round2(subtotal + igv);
  return {
    unidad_de_medida: line.unitCode || 'ZZ',
    codigo: '',
    codigo_producto_sunat: '',
    descripcion: line.description,
    cantidad: line.quantity,
    valor_unitario: round2(line.unitValue),
    precio_unitario:
      line.quantity > 0 ? round2(total / line.quantity) : round2(total),
    descuento: '',
    subtotal,
    tipo_de_igv:
      NUBEFACT_TIPO_IGV[line.affectation] ?? NUBEFACT_TIPO_IGV.TAXABLE,
    igv,
    total,
    anticipo_regularizacion: false,
    anticipo_documento_serie: '',
    anticipo_documento_numero: '',
  };
}

/**
 * JSON `generar_comprobante` para factura, boleta, NC o ND. `porcentaje_de_igv`
 * es la tasa total del tributo 1000 (IGV + IPM = 18 % en 2026).
 */
export function buildNubefactComprobante(
  doc: CpeProviderStructuredDocument,
): NubefactComprobanteRequest {
  const d = doc.data;
  const typeCode =
    doc.kind === 'INVOICE'
      ? doc.data.typeCode
      : doc.data.kind === 'CREDIT'
        ? '07'
        : '08';
  const tipo = NUBEFACT_TIPO_COMPROBANTE[typeCode];
  if (!tipo) {
    throw new Error(
      `Tipo de comprobante no admitido por Nubefact: ${typeCode}`,
    );
  }
  const moneda = NUBEFACT_MONEDA[d.currencyCode];
  if (!moneda) {
    throw new Error(`Moneda no admitida por Nubefact: ${d.currencyCode}`);
  }
  if (d.currencyCode !== 'PEN' && !(doc.exchangeRate && doc.exchangeRate > 0)) {
    throw new Error(
      `El comprobante en ${d.currencyCode} necesita tipo de cambio para enviarse a Nubefact.`,
    );
  }
  const totals = computeCpeTotals(d.lines, d.igvPercent);
  const detraccion = doc.kind === 'INVOICE' ? doc.data.detraccion : null;
  const operationType =
    (doc.kind === 'INVOICE' ? doc.data.operationType : undefined) ??
    (detraccion ? '1001' : '0101');
  const installments = d.installments ?? [];

  const body: NubefactComprobanteRequest = {
    operacion: NUBEFACT_OPERATION.GENERAR_COMPROBANTE,
    tipo_de_comprobante: tipo,
    serie: d.series,
    numero: nubefactNumero(d.number),
    sunat_transaction: NUBEFACT_SUNAT_TRANSACTION[operationType] ?? 1,
    cliente_tipo_de_documento: nubefactClienteTipoDocumento(d.customer.docType),
    cliente_numero_de_documento:
      nubefactClienteTipoDocumento(d.customer.docType) === '-'
        ? d.customer.docNumber?.trim() || '00000000'
        : d.customer.docNumber.trim(),
    cliente_denominacion: d.customer.name || 'CLIENTES VARIOS',
    cliente_direccion: d.customer.address ?? '',
    cliente_email: doc.customerEmail ?? '',
    cliente_email_1: '',
    cliente_email_2: '',
    fecha_de_emision: nubefactDate(d.issueDate),
    fecha_de_vencimiento: d.dueDate ? nubefactDate(d.dueDate) : '',
    moneda,
    tipo_de_cambio:
      d.currencyCode === 'PEN' ? '' : round3(doc.exchangeRate as number),
    porcentaje_de_igv: round2(d.igvPercent),
    descuento_global: '',
    total_descuento: '',
    total_anticipo: '',
    total_gravada: totals.taxableAmount || '',
    total_inafecta: totals.nonTaxableAmount || '',
    total_exonerada: totals.exemptAmount || '',
    total_igv: totals.igvAmount,
    total_gratuita: '',
    total_otros_cargos: '',
    total: totals.totalAmount,
    percepcion_tipo: '',
    percepcion_base_imponible: '',
    total_percepcion: '',
    total_incluido_percepcion: '',
    detraccion: Boolean(detraccion),
    observaciones: doc.notes ?? '',
    documento_que_se_modifica_tipo: '',
    documento_que_se_modifica_serie: '',
    documento_que_se_modifica_numero: '',
    tipo_de_nota_de_credito: '',
    tipo_de_nota_de_debito: '',
    enviar_automaticamente_a_la_sunat: true,
    enviar_automaticamente_al_cliente: Boolean(doc.customerEmail),
    codigo_unico: `${d.series}-${d.number}`,
    condiciones_de_pago: installments.length ? 'CRÉDITO' : 'CONTADO',
    medio_de_pago: '',
    placa_vehiculo: '',
    orden_compra_servicio: '',
    formato_de_pdf: '',
    items: d.lines.map((l) => mapItem(l, d.igvPercent)),
  };
  if (totals.exportAmount > 0) body.total_exportacion = totals.exportAmount;

  if (installments.length) {
    body.venta_al_credito = installments.map((inst, idx) => ({
      cuota: idx + 1,
      fecha_de_pago: nubefactDate(inst.dueDate),
      importe: round2(inst.amount),
    }));
  }

  if (detraccion) {
    // Código del bien o servicio (catálogo 54) en su forma numérica: 022 → 22.
    body.detraccion_tipo = Number.parseInt(detraccion.goodsServiceCode, 10);
    body.detraccion_total = round2(detraccion.amountPen);
    body.detraccion_porcentaje = round2(detraccion.ratePercent);
    // 1 = 001 Depósito en cuenta (Banco de la Nación).
    body.medio_de_pago_detraccion = 1;
  }

  if (doc.kind === 'NOTE') {
    const ref = doc.data.references[0];
    if (!ref) {
      throw new Error('La nota debe indicar el comprobante que modifica.');
    }
    body.documento_que_se_modifica_tipo = ref.typeCode === '03' ? 2 : 1;
    body.documento_que_se_modifica_serie = ref.series;
    body.documento_que_se_modifica_numero = nubefactNumero(ref.number);
    const reason = Number.parseInt(doc.data.reasonCode, 10);
    if (doc.data.kind === 'CREDIT') body.tipo_de_nota_de_credito = reason;
    else body.tipo_de_nota_de_debito = reason;
    if (!body.observaciones) body.observaciones = doc.data.reasonDescription;
  }
  return body;
}

export function buildNubefactConsulta(input: {
  typeCode: string;
  series: string;
  number: string;
}) {
  return {
    operacion: NUBEFACT_OPERATION.CONSULTAR_COMPROBANTE,
    tipo_de_comprobante: NUBEFACT_TIPO_COMPROBANTE[input.typeCode] ?? 1,
    serie: input.series,
    numero: nubefactNumero(input.number),
  };
}

export function buildNubefactAnulacion(doc: CpeProviderVoidedDocument) {
  return {
    operacion: NUBEFACT_OPERATION.GENERAR_ANULACION,
    tipo_de_comprobante: NUBEFACT_TIPO_COMPROBANTE[doc.typeCode] ?? 1,
    serie: doc.series,
    numero: nubefactNumero(doc.number),
    motivo: doc.reason.slice(0, 100),
    codigo_unico: '',
  };
}

export function buildNubefactConsultaAnulacion(doc: CpeProviderVoidedDocument) {
  return {
    operacion: NUBEFACT_OPERATION.CONSULTAR_ANULACION,
    tipo_de_comprobante: NUBEFACT_TIPO_COMPROBANTE[doc.typeCode] ?? 1,
    serie: doc.series,
    numero: nubefactNumero(doc.number),
  };
}

// ------------------------------------------------------------------
// Respuestas
// ------------------------------------------------------------------

/** Códigos de error documentados por Nubefact (campo `codigo`). */
export const NUBEFACT_ERROR_CODE = {
  TOKEN_INVALIDO: 10,
  RUTA_INVALIDA: 11,
  CONTENT_TYPE: 12,
  FORMATO_INVALIDO: 20,
  OPERACION_NO_COMPLETADA: 21,
  FUERA_DE_PLAZO: 22,
  YA_EXISTE: 23,
  NO_EXISTE: 24,
  ERROR_INTERNO: 40,
  CUENTA_SUSPENDIDA: 50,
  CUENTA_SUSPENDIDA_PAGO: 51,
} as const;

export class NubefactApiError extends Error {
  constructor(
    message: string,
    readonly code: number | null,
    readonly httpStatus: number | null,
    /** Error transitorio (red, 5xx, error interno): se puede reintentar. */
    readonly retryable: boolean,
    /** Credenciales o RUTA inválidas. */
    readonly isAuthError: boolean,
  ) {
    super(message);
    this.name = 'NubefactApiError';
  }
}

function text(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return '';
}

/** Mensaje en español a partir del error de Nubefact (sin datos sensibles). */
export function nubefactErrorMessage(
  code: number | null,
  detail: string,
  httpStatus: number | null,
): string {
  const suffix = detail ? ` Detalle de Nubefact: ${detail}` : '';
  switch (code) {
    case NUBEFACT_ERROR_CODE.TOKEN_INVALIDO:
      return 'Nubefact rechazó el TOKEN (incorrecto o eliminado). Copie de nuevo el TOKEN desde el panel de Nubefact, opción «API (Integración)», del mismo ambiente que la RUTA.';
    case NUBEFACT_ERROR_CODE.RUTA_INVALIDA:
      return 'La RUTA de Nubefact no es correcta. Cópiela exactamente desde el panel de Nubefact, opción «API (Integración)».';
    case NUBEFACT_ERROR_CODE.CONTENT_TYPE:
      return `Nubefact no aceptó el formato de la solicitud.${suffix}`;
    case NUBEFACT_ERROR_CODE.FORMATO_INVALIDO:
      return `El comprobante no cumple el formato que exige Nubefact.${suffix}`;
    case NUBEFACT_ERROR_CODE.OPERACION_NO_COMPLETADA:
      return `Nubefact no pudo completar la operación.${suffix}`;
    case NUBEFACT_ERROR_CODE.FUERA_DE_PLAZO:
      return `El comprobante está fuera del plazo de envío permitido.${suffix}`;
    case NUBEFACT_ERROR_CODE.YA_EXISTE:
      return `El comprobante ya existe en Nubefact.${suffix}`;
    case NUBEFACT_ERROR_CODE.NO_EXISTE:
      return 'El comprobante no existe en Nubefact o aún no fue enviado.';
    case NUBEFACT_ERROR_CODE.ERROR_INTERNO:
      return `Nubefact tuvo un error interno. Vuelva a intentarlo en unos minutos.${suffix}`;
    case NUBEFACT_ERROR_CODE.CUENTA_SUSPENDIDA:
    case NUBEFACT_ERROR_CODE.CUENTA_SUSPENDIDA_PAGO:
      return 'La cuenta de Nubefact está suspendida. Comuníquese con Nubefact para reactivarla.';
    default:
      if (httpStatus === 401 || httpStatus === 403)
        return nubefactErrorMessage(
          NUBEFACT_ERROR_CODE.TOKEN_INVALIDO,
          '',
          null,
        );
      if (httpStatus === 404)
        return nubefactErrorMessage(
          NUBEFACT_ERROR_CODE.RUTA_INVALIDA,
          '',
          null,
        );
      if (httpStatus && httpStatus >= 500)
        return `Nubefact no está disponible (HTTP ${httpStatus}). Vuelva a intentarlo en unos minutos.`;
      return `Nubefact devolvió un error.${suffix}`;
  }
}

/** Convierte un cuerpo `{ errors, codigo }` (o un HTTP no 2xx) en NubefactApiError. */
export function nubefactErrorFrom(
  body: unknown,
  httpStatus: number | null,
): NubefactApiError | null {
  const obj =
    body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const detail = text(obj.errors);
  const rawCode = obj.codigo;
  const code =
    rawCode === undefined || rawCode === null || rawCode === ''
      ? null
      : Number(rawCode);
  const isHttpError = httpStatus !== null && httpStatus >= 400;
  if (!detail && code === null && !isHttpError) return null;
  const effectiveCode = code !== null && Number.isFinite(code) ? code : null;
  const isAuthError =
    effectiveCode === NUBEFACT_ERROR_CODE.TOKEN_INVALIDO ||
    effectiveCode === NUBEFACT_ERROR_CODE.RUTA_INVALIDA ||
    (effectiveCode === null &&
      (httpStatus === 401 || httpStatus === 403 || httpStatus === 404));
  const retryable =
    effectiveCode === NUBEFACT_ERROR_CODE.ERROR_INTERNO ||
    (effectiveCode === null && httpStatus !== null && httpStatus >= 500);
  return new NubefactApiError(
    nubefactErrorMessage(effectiveCode, detail, httpStatus),
    effectiveCode,
    httpStatus,
    retryable,
    isAuthError,
  );
}

function sunatCodeNumber(code: string): number | null {
  const n = Number.parseInt(code, 10);
  return Number.isFinite(n) ? n : null;
}

/**
 * Respuesta de generar/consultar comprobante o anulación → resultado del envío.
 * - aceptada_por_sunat true → ACCEPTED (OBSERVED si trae observaciones, códigos ≥ 4000).
 * - false con código de rechazo (2000–3999) o descripción «rechaz…» → REJECTED.
 * - false sin rechazo → SENT (pendiente: consultar luego el estado).
 */
export function mapNubefactResult(
  body: unknown,
  now: Date,
): CpeProviderSendOutput {
  const obj =
    body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const accepted =
    obj.aceptada_por_sunat === true || obj.aceptada_por_sunat === 'true';
  const description = text(obj.sunat_description);
  const note = text(obj.sunat_note);
  const responseCode = text(obj.sunat_responsecode);
  const soapError = text(obj.sunat_soap_error);
  const numericCode = sunatCodeNumber(responseCode);
  const link = (v: unknown) => text(v) || null;

  let sunatStatus: CpeProviderSendOutput['sunatStatus'];
  let message: string;
  if (accepted) {
    const observed =
      Boolean(note) || (numericCode !== null && numericCode >= 4000);
    sunatStatus = observed ? 'OBSERVED' : 'ACCEPTED';
    message = [
      description || 'Aceptado por SUNAT.',
      note && `Observaciones: ${note}`,
    ]
      .filter(Boolean)
      .join(' ');
  } else if (
    (numericCode !== null && numericCode >= 2000 && numericCode < 4000) ||
    /rechaz/i.test(description)
  ) {
    sunatStatus = 'REJECTED';
    message = [description || 'Rechazado por SUNAT.', note, soapError]
      .filter(Boolean)
      .join(' ');
  } else {
    sunatStatus = 'SENT';
    message = [
      'Recibido por Nubefact; pendiente de respuesta de SUNAT/OSE. Use «Consultar estado» más tarde.',
      description,
      soapError && `Detalle: ${soapError}`,
    ]
      .filter(Boolean)
      .join(' ');
  }
  const cdrUrl = link(obj.enlace_del_cdr);
  return {
    sunatStatus,
    responseCode: responseCode || (accepted ? '0' : ''),
    responseMessage: message,
    cdrReference: cdrUrl,
    cdrContent: null,
    ticket: link(obj.sunat_ticket_numero),
    isSimulated: false,
    sentAt: now,
    acceptedAt: accepted ? now : null,
    pdfUrl: link(obj.enlace_del_pdf),
    xmlUrl: link(obj.enlace_del_xml),
    cdrUrl,
    qrContent: link(obj.cadena_para_codigo_qr),
    hashCode: link(obj.codigo_hash),
  };
}

/** Une los resultados de varias anulaciones (una llamada por comprobante). */
export function mergeNubefactResults(
  results: { ref: string; result: CpeProviderSendOutput }[],
  now: Date,
): CpeProviderSendOutput {
  const statuses = results.map((r) => r.result.sunatStatus);
  const sunatStatus: CpeProviderSendOutput['sunatStatus'] = statuses.includes(
    'REJECTED',
  )
    ? 'REJECTED'
    : statuses.every((s) => s === 'ACCEPTED' || s === 'OBSERVED')
      ? statuses.includes('OBSERVED')
        ? 'OBSERVED'
        : 'ACCEPTED'
      : 'SENT';
  const single = results.length === 1 ? results[0].result : null;
  const tickets = results
    .map((r) => r.result.ticket)
    .filter((t): t is string => Boolean(t));
  return {
    sunatStatus,
    responseCode:
      single?.responseCode ?? (sunatStatus === 'ACCEPTED' ? '0' : ''),
    responseMessage: single
      ? single.responseMessage
      : results.map((r) => `${r.ref}: ${r.result.responseMessage}`).join(' | '),
    cdrReference: single?.cdrReference ?? null,
    cdrContent: null,
    ticket: tickets.length ? tickets.join(',') : null,
    isSimulated: false,
    sentAt: now,
    acceptedAt:
      sunatStatus === 'ACCEPTED' || sunatStatus === 'OBSERVED' ? now : null,
    pdfUrl: single?.pdfUrl ?? null,
    xmlUrl: single?.xmlUrl ?? null,
    cdrUrl: single?.cdrUrl ?? null,
    qrContent: null,
    hashCode: null,
  };
}
