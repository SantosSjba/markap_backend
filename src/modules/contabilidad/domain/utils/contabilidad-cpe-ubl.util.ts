import {
  CONTABILIDAD_CPE_AFFECTATION_CODE,
  CONTABILIDAD_CPE_DEADLINE_DAYS,
  CONTABILIDAD_CPE_DETRACTION_PAYMENT_MEANS_CODE,
  CONTABILIDAD_CPE_LEGEND_CODE,
  CONTABILIDAD_CPE_OPERATION_TYPE,
  CONTABILIDAD_CPE_SINGLE_REFERENCE_FROM,
  CONTABILIDAD_CPE_TAX_SCHEME,
} from '../constants/contabilidad-cpe.defaults';
import { roundPenAmount } from './contabilidad-journal-amounts';

/**
 * Constructores UBL 2.1 para SUNAT (factura/boleta, notas de crédito/débito,
 * resumen diario y comunicación de baja). El XML se genera SIN firma: el nodo
 * ext:UBLExtensions/ext:ExtensionContent queda vacío para que el OSE/PSE (o el
 * firmador con certificado digital) inserte la firma XMLDSig.
 */

export interface CpeParty {
  /** Catálogo 06: 6 = RUC, 1 = DNI, 4 = carné de extranjería, 7 = pasaporte, 0 = varios. */
  docType: string;
  docNumber: string;
  name: string;
  tradeName?: string | null;
  address?: string | null;
  ubigeo?: string | null;
}

export interface CpeLine {
  description: string;
  quantity: number;
  /** Catálogo 03 (NIU bienes, ZZ servicios). */
  unitCode: string;
  /** Valor unitario SIN impuestos, en la moneda del comprobante. */
  unitValue: number;
  /** TAXABLE | EXEMPT | NON_TAXABLE | EXPORT */
  affectation: string;
}

export interface CpeInstallment {
  amount: number;
  /** AAAA-MM-DD */
  dueDate: string;
}

export interface CpeDetraccionInfo {
  /** Catálogo 54 (p. ej. 022). */
  goodsServiceCode: string;
  ratePercent: number;
  /** Importe de la detracción en soles. */
  amountPen: number;
  /** Cuenta de detracciones en el Banco de la Nación del emisor. */
  bankAccount: string;
}

export interface CpeInvoiceDocument {
  /** 01 factura, 03 boleta */
  typeCode: string;
  series: string;
  number: string;
  /** AAAA-MM-DD */
  issueDate: string;
  issueTime?: string;
  dueDate?: string | null;
  currencyCode: string;
  issuer: CpeParty;
  customer: CpeParty;
  lines: CpeLine[];
  /** Tasa del tributo 1000 (IGV + IPM) vigente a la fecha de emisión, p. ej. 18. */
  igvPercent: number;
  /** Contado (sin cuotas) o crédito (con cuotas). */
  installments?: CpeInstallment[];
  detraccion?: CpeDetraccionInfo | null;
  /** Catálogo 51; por defecto 0101 o 1001 si hay detracción. */
  operationType?: string;
}

export interface CpeNoteDocument extends Omit<
  CpeInvoiceDocument,
  'typeCode' | 'installments'
> {
  kind: 'CREDIT' | 'DEBIT';
  /** Catálogo 09 (NC) o 10 (ND). */
  reasonCode: string;
  reasonDescription: string;
  /** Comprobantes modificados. Desde 2027-01-01 solo se admite uno. */
  references: { typeCode: string; series: string; number: string }[];
  installments?: CpeInstallment[];
}

export interface CpeTotals {
  taxableAmount: number;
  exemptAmount: number;
  nonTaxableAmount: number;
  exportAmount: number;
  lineExtension: number;
  igvAmount: number;
  totalAmount: number;
}

export function escapeXml(value: string | number): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

const fmt = (n: number) => roundPenAmount(n).toFixed(2);

function lineValues(line: CpeLine, igvPercent: number) {
  const lineExtension = roundPenAmount(line.quantity * line.unitValue);
  const rate = line.affectation === 'TAXABLE' ? igvPercent : 0;
  const tax = roundPenAmount((lineExtension * rate) / 100);
  const unitPriceWithTax =
    line.quantity > 0
      ? roundPenAmount((lineExtension + tax) / line.quantity)
      : 0;
  return { lineExtension, tax, rate, unitPriceWithTax };
}

export function computeCpeTotals(
  lines: CpeLine[],
  igvPercent: number,
): CpeTotals {
  const totals: CpeTotals = {
    taxableAmount: 0,
    exemptAmount: 0,
    nonTaxableAmount: 0,
    exportAmount: 0,
    lineExtension: 0,
    igvAmount: 0,
    totalAmount: 0,
  };
  for (const line of lines) {
    const v = lineValues(line, igvPercent);
    totals.lineExtension += v.lineExtension;
    totals.igvAmount += v.tax;
    if (line.affectation === 'TAXABLE') totals.taxableAmount += v.lineExtension;
    else if (line.affectation === 'EXEMPT')
      totals.exemptAmount += v.lineExtension;
    else if (line.affectation === 'EXPORT')
      totals.exportAmount += v.lineExtension;
    else totals.nonTaxableAmount += v.lineExtension;
  }
  for (const key of Object.keys(totals) as (keyof CpeTotals)[]) {
    totals[key] = roundPenAmount(totals[key]);
  }
  totals.totalAmount = roundPenAmount(totals.lineExtension + totals.igvAmount);
  return totals;
}

// ------------------------------------------------------------------
// Monto en letras (leyenda 1000)
// ------------------------------------------------------------------

const UNITS = [
  '',
  'UNO',
  'DOS',
  'TRES',
  'CUATRO',
  'CINCO',
  'SEIS',
  'SIETE',
  'OCHO',
  'NUEVE',
  'DIEZ',
  'ONCE',
  'DOCE',
  'TRECE',
  'CATORCE',
  'QUINCE',
  'DIECISEIS',
  'DIECISIETE',
  'DIECIOCHO',
  'DIECINUEVE',
  'VEINTE',
  'VEINTIUNO',
  'VEINTIDOS',
  'VEINTITRES',
  'VEINTICUATRO',
  'VEINTICINCO',
  'VEINTISEIS',
  'VEINTISIETE',
  'VEINTIOCHO',
  'VEINTINUEVE',
];
const TENS = [
  '',
  '',
  '',
  'TREINTA',
  'CUARENTA',
  'CINCUENTA',
  'SESENTA',
  'SETENTA',
  'OCHENTA',
  'NOVENTA',
];
const HUNDREDS = [
  '',
  'CIENTO',
  'DOSCIENTOS',
  'TRESCIENTOS',
  'CUATROCIENTOS',
  'QUINIENTOS',
  'SEISCIENTOS',
  'SETECIENTOS',
  'OCHOCIENTOS',
  'NOVECIENTOS',
];

function below1000(n: number): string {
  if (n === 0) return '';
  if (n === 100) return 'CIEN';
  const h = Math.floor(n / 100);
  const rest = n % 100;
  const parts: string[] = [];
  if (h) parts.push(HUNDREDS[h]);
  if (rest < 30) {
    if (rest) parts.push(UNITS[rest]);
  } else {
    const t = Math.floor(rest / 10);
    const u = rest % 10;
    parts.push(u ? `${TENS[t]} Y ${UNITS[u]}` : TENS[t]);
  }
  return parts.join(' ');
}

export function integerToSpanishWords(value: number): string {
  const n = Math.floor(Math.abs(value));
  if (n === 0) return 'CERO';
  const millions = Math.floor(n / 1_000_000);
  const thousands = Math.floor((n % 1_000_000) / 1000);
  const rest = n % 1000;
  const parts: string[] = [];
  if (millions) {
    parts.push(
      millions === 1 ? 'UN MILLON' : `${below1000(millions)} MILLONES`,
    );
  }
  if (thousands) {
    parts.push(thousands === 1 ? 'MIL' : `${below1000(thousands)} MIL`);
  }
  if (rest) parts.push(below1000(rest));
  return parts
    .join(' ')
    .replace(/VEINTIUNO MIL/g, 'VEINTIUN MIL')
    .replace(/UNO MIL/g, 'UN MIL')
    .replace(/UNO MILLONES/g, 'UN MILLONES')
    .trim();
}

const CURRENCY_WORDS: Record<string, string> = {
  PEN: 'SOLES',
  USD: 'DÓLARES AMERICANOS',
  EUR: 'EUROS',
};

/** "SON: MIL CIENTO OCHENTA CON 00/100 SOLES" */
export function amountToWords(amount: number, currencyCode: string): string {
  const rounded = roundPenAmount(amount);
  const integer = Math.floor(rounded);
  const cents = Math.round((rounded - integer) * 100);
  const currency = CURRENCY_WORDS[currencyCode] ?? currencyCode;
  return `SON: ${integerToSpanishWords(integer)} CON ${String(cents).padStart(2, '0')}/100 ${currency}`;
}

// ------------------------------------------------------------------
// Validaciones y plazos
// ------------------------------------------------------------------

/** Exige una sola referencia en NC/ND emitidas desde el 01/01/2027. */
export function assertNoteReferences(
  issueDate: string,
  references: unknown[],
): void {
  if (references.length === 0) {
    throw new Error('La nota debe indicar el comprobante que modifica.');
  }
  if (
    issueDate.slice(0, 10) >= CONTABILIDAD_CPE_SINGLE_REFERENCE_FROM &&
    references.length > 1
  ) {
    throw new Error(
      'Desde el 01/01/2027 cada nota de crédito o débito solo puede modificar un comprobante.',
    );
  }
}

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export type CpeDeadlineKind = keyof typeof CONTABILIDAD_CPE_DEADLINE_DAYS;

/**
 * Fecha límite de envío (AAAA-MM-DD): el plazo se cuenta en días calendario
 * desde el día siguiente a la emisión.
 */
export function cpeSendDeadline(
  kind: CpeDeadlineKind,
  issueDate: string,
): string {
  return addDays(issueDate, CONTABILIDAD_CPE_DEADLINE_DAYS[kind]);
}

export function isPastDeadline(deadline: string, today: string): boolean {
  return today.slice(0, 10) > deadline.slice(0, 10);
}

// ------------------------------------------------------------------
// XML
// ------------------------------------------------------------------

const NS_COMMON = `xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
  xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2"
  xmlns:ds="http://www.w3.org/2000/09/xmldsig#"
  xmlns:ext="urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2"`;

const SIGNATURE_PLACEHOLDER = `  <ext:UBLExtensions>
    <ext:UBLExtension>
      <ext:ExtensionContent/>
    </ext:UBLExtension>
  </ext:UBLExtensions>`;

function signatureNode(issuer: CpeParty): string {
  return `  <cac:Signature>
    <cbc:ID>SIGN-${escapeXml(issuer.docNumber)}</cbc:ID>
    <cac:SignatoryParty>
      <cac:PartyIdentification><cbc:ID>${escapeXml(issuer.docNumber)}</cbc:ID></cac:PartyIdentification>
      <cac:PartyName><cbc:Name><![CDATA[${issuer.name}]]></cbc:Name></cac:PartyName>
    </cac:SignatoryParty>
    <cac:DigitalSignatureAttachment>
      <cac:ExternalReference><cbc:URI>#SIGN-${escapeXml(issuer.docNumber)}</cbc:URI></cac:ExternalReference>
    </cac:DigitalSignatureAttachment>
  </cac:Signature>`;
}

function supplierNode(issuer: CpeParty): string {
  return `  <cac:AccountingSupplierParty>
    <cac:Party>
      <cac:PartyIdentification><cbc:ID schemeID="6" schemeName="Documento de Identidad" schemeAgencyName="PE:SUNAT" schemeURI="urn:pe:gob:sunat:cpe:see:gem:catalogos:catalogo06">${escapeXml(issuer.docNumber)}</cbc:ID></cac:PartyIdentification>${
        issuer.tradeName
          ? `
      <cac:PartyName><cbc:Name><![CDATA[${issuer.tradeName}]]></cbc:Name></cac:PartyName>`
          : ''
      }
      <cac:PartyLegalEntity>
        <cbc:RegistrationName><![CDATA[${issuer.name}]]></cbc:RegistrationName>
        <cac:RegistrationAddress>${issuer.ubigeo ? `<cbc:ID schemeName="Ubigeos" schemeAgencyName="PE:INEI">${escapeXml(issuer.ubigeo)}</cbc:ID>` : ''}<cbc:AddressTypeCode listAgencyName="PE:SUNAT" listName="Establecimientos anexos">0000</cbc:AddressTypeCode><cac:AddressLine><cbc:Line><![CDATA[${issuer.address ?? ''}]]></cbc:Line></cac:AddressLine><cac:Country><cbc:IdentificationCode listID="ISO 3166-1" listAgencyName="United Nations Economic Commission for Europe" listName="Country">PE</cbc:IdentificationCode></cac:Country></cac:RegistrationAddress>
      </cac:PartyLegalEntity>
    </cac:Party>
  </cac:AccountingSupplierParty>`;
}

function customerNode(customer: CpeParty): string {
  return `  <cac:AccountingCustomerParty>
    <cac:Party>
      <cac:PartyIdentification><cbc:ID schemeID="${escapeXml(customer.docType)}" schemeName="Documento de Identidad" schemeAgencyName="PE:SUNAT" schemeURI="urn:pe:gob:sunat:cpe:see:gem:catalogos:catalogo06">${escapeXml(customer.docNumber)}</cbc:ID></cac:PartyIdentification>
      <cac:PartyLegalEntity>
        <cbc:RegistrationName><![CDATA[${customer.name}]]></cbc:RegistrationName>${
          customer.address
            ? `
        <cac:RegistrationAddress><cac:AddressLine><cbc:Line><![CDATA[${customer.address}]]></cbc:Line></cac:AddressLine></cac:RegistrationAddress>`
            : ''
        }
      </cac:PartyLegalEntity>
    </cac:Party>
  </cac:AccountingCustomerParty>`;
}

function paymentNodes(
  currency: string,
  total: number,
  installments: CpeInstallment[] | undefined,
  detraccion: CpeDetraccionInfo | null | undefined,
): string {
  const parts: string[] = [];
  if (detraccion) {
    parts.push(`  <cac:PaymentMeans>
    <cbc:ID>Detraccion</cbc:ID>
    <cbc:PaymentMeansCode listName="Medio de pago" listAgencyName="PE:SUNAT" listURI="urn:pe:gob:sunat:cpe:see:gem:catalogos:catalogo59">${CONTABILIDAD_CPE_DETRACTION_PAYMENT_MEANS_CODE}</cbc:PaymentMeansCode>
    <cac:PayeeFinancialAccount><cbc:ID>${escapeXml(detraccion.bankAccount)}</cbc:ID></cac:PayeeFinancialAccount>
  </cac:PaymentMeans>
  <cac:PaymentTerms>
    <cbc:ID>Detraccion</cbc:ID>
    <cbc:PaymentMeansID schemeName="Codigo de detraccion" schemeAgencyName="PE:SUNAT" schemeURI="urn:pe:gob:sunat:cpe:see:gem:catalogos:catalogo54">${escapeXml(detraccion.goodsServiceCode)}</cbc:PaymentMeansID>
    <cbc:PaymentPercent>${fmt(detraccion.ratePercent)}</cbc:PaymentPercent>
    <cbc:Amount currencyID="PEN">${fmt(detraccion.amountPen)}</cbc:Amount>
  </cac:PaymentTerms>`);
  }
  if (!installments || installments.length === 0) {
    parts.push(`  <cac:PaymentTerms>
    <cbc:ID>FormaPago</cbc:ID>
    <cbc:PaymentMeansID>Contado</cbc:PaymentMeansID>
  </cac:PaymentTerms>`);
  } else {
    const pending = roundPenAmount(
      installments.reduce((s, i) => s + i.amount, 0),
    );
    parts.push(`  <cac:PaymentTerms>
    <cbc:ID>FormaPago</cbc:ID>
    <cbc:PaymentMeansID>Credito</cbc:PaymentMeansID>
    <cbc:Amount currencyID="${escapeXml(currency)}">${fmt(pending || total)}</cbc:Amount>
  </cac:PaymentTerms>`);
    installments.forEach((inst, idx) => {
      parts.push(`  <cac:PaymentTerms>
    <cbc:ID>FormaPago</cbc:ID>
    <cbc:PaymentMeansID>Cuota${String(idx + 1).padStart(3, '0')}</cbc:PaymentMeansID>
    <cbc:Amount currencyID="${escapeXml(currency)}">${fmt(inst.amount)}</cbc:Amount>
    <cbc:PaymentDueDate>${escapeXml(inst.dueDate)}</cbc:PaymentDueDate>
  </cac:PaymentTerms>`);
    });
  }
  return parts.join('\n');
}

function taxTotalNode(
  currency: string,
  totals: CpeTotals,
  igvPercent: number,
): string {
  const c = escapeXml(currency);
  const subtotals: string[] = [];
  const push = (key: string, base: number, tax: number) => {
    const scheme = CONTABILIDAD_CPE_TAX_SCHEME[key];
    subtotals.push(`    <cac:TaxSubtotal>
      <cbc:TaxableAmount currencyID="${c}">${fmt(base)}</cbc:TaxableAmount>
      <cbc:TaxAmount currencyID="${c}">${fmt(tax)}</cbc:TaxAmount>
      <cac:TaxCategory>
        <cac:TaxScheme><cbc:ID schemeName="Codigo de tributos" schemeAgencyName="PE:SUNAT" schemeURI="urn:pe:gob:sunat:cpe:see:gem:catalogos:catalogo05">${scheme.id}</cbc:ID><cbc:Name>${scheme.name}</cbc:Name><cbc:TaxTypeCode>${scheme.typeCode}</cbc:TaxTypeCode></cac:TaxScheme>
      </cac:TaxCategory>
    </cac:TaxSubtotal>`);
  };
  if (totals.taxableAmount > 0 || totals.lineExtension === 0)
    push('TAXABLE', totals.taxableAmount, totals.igvAmount);
  if (totals.exemptAmount > 0) push('EXEMPT', totals.exemptAmount, 0);
  if (totals.nonTaxableAmount > 0)
    push('NON_TAXABLE', totals.nonTaxableAmount, 0);
  if (totals.exportAmount > 0) push('EXPORT', totals.exportAmount, 0);
  void igvPercent;
  return `  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="${c}">${fmt(totals.igvAmount)}</cbc:TaxAmount>
${subtotals.join('\n')}
  </cac:TaxTotal>`;
}

function lineNode(
  tag: 'InvoiceLine' | 'CreditNoteLine' | 'DebitNoteLine',
  quantityTag: 'InvoicedQuantity' | 'CreditedQuantity' | 'DebitedQuantity',
  line: CpeLine,
  index: number,
  currency: string,
  igvPercent: number,
): string {
  const c = escapeXml(currency);
  const v = lineValues(line, igvPercent);
  const scheme =
    CONTABILIDAD_CPE_TAX_SCHEME[line.affectation] ??
    CONTABILIDAD_CPE_TAX_SCHEME.TAXABLE;
  const affectationCode =
    CONTABILIDAD_CPE_AFFECTATION_CODE[line.affectation] ??
    CONTABILIDAD_CPE_AFFECTATION_CODE.TAXABLE;
  return `  <cac:${tag}>
    <cbc:ID>${index + 1}</cbc:ID>
    <cbc:${quantityTag} unitCode="${escapeXml(line.unitCode)}" unitCodeListID="UN/ECE rec 20" unitCodeListAgencyName="United Nations Economic Commission for Europe">${line.quantity}</cbc:${quantityTag}>
    <cbc:LineExtensionAmount currencyID="${c}">${fmt(v.lineExtension)}</cbc:LineExtensionAmount>
    <cac:PricingReference>
      <cac:AlternativeConditionPrice>
        <cbc:PriceAmount currencyID="${c}">${fmt(v.unitPriceWithTax)}</cbc:PriceAmount>
        <cbc:PriceTypeCode listName="Tipo de Precio" listAgencyName="PE:SUNAT" listURI="urn:pe:gob:sunat:cpe:see:gem:catalogos:catalogo16">01</cbc:PriceTypeCode>
      </cac:AlternativeConditionPrice>
    </cac:PricingReference>
    <cac:TaxTotal>
      <cbc:TaxAmount currencyID="${c}">${fmt(v.tax)}</cbc:TaxAmount>
      <cac:TaxSubtotal>
        <cbc:TaxableAmount currencyID="${c}">${fmt(v.lineExtension)}</cbc:TaxableAmount>
        <cbc:TaxAmount currencyID="${c}">${fmt(v.tax)}</cbc:TaxAmount>
        <cac:TaxCategory>
          <cbc:Percent>${fmt(v.rate)}</cbc:Percent>
          <cbc:TaxExemptionReasonCode listAgencyName="PE:SUNAT" listName="Afectacion del IGV" listURI="urn:pe:gob:sunat:cpe:see:gem:catalogos:catalogo07">${affectationCode}</cbc:TaxExemptionReasonCode>
          <cac:TaxScheme><cbc:ID schemeName="Codigo de tributos" schemeAgencyName="PE:SUNAT" schemeURI="urn:pe:gob:sunat:cpe:see:gem:catalogos:catalogo05">${scheme.id}</cbc:ID><cbc:Name>${scheme.name}</cbc:Name><cbc:TaxTypeCode>${scheme.typeCode}</cbc:TaxTypeCode></cac:TaxScheme>
        </cac:TaxCategory>
      </cac:TaxSubtotal>
    </cac:TaxTotal>
    <cac:Item><cbc:Description><![CDATA[${line.description}]]></cbc:Description></cac:Item>
    <cac:Price><cbc:PriceAmount currencyID="${c}">${line.unitValue.toFixed(2)}</cbc:PriceAmount></cac:Price>
  </cac:${tag}>`;
}

function legendNodes(
  totals: CpeTotals,
  currency: string,
  detraccion: CpeDetraccionInfo | null | undefined,
): string {
  const notes = [
    `  <cbc:Note languageLocaleID="${CONTABILIDAD_CPE_LEGEND_CODE.MONTO_EN_LETRAS}"><![CDATA[${amountToWords(totals.totalAmount, currency)}]]></cbc:Note>`,
  ];
  if (detraccion) {
    notes.push(
      `  <cbc:Note languageLocaleID="${CONTABILIDAD_CPE_LEGEND_CODE.DETRACCION}"><![CDATA[Operación sujeta al Sistema de Pago de Obligaciones Tributarias]]></cbc:Note>`,
    );
  }
  return notes.join('\n');
}

export interface CpeBuildResult {
  xml: string;
  documentId: string;
  totals: CpeTotals;
  operationType: string;
}

export function buildInvoiceUbl(doc: CpeInvoiceDocument): CpeBuildResult {
  const totals = computeCpeTotals(doc.lines, doc.igvPercent);
  const operationType =
    doc.operationType ??
    (doc.detraccion
      ? CONTABILIDAD_CPE_OPERATION_TYPE.OPERACION_SUJETA_DETRACCION
      : CONTABILIDAD_CPE_OPERATION_TYPE.VENTA_INTERNA);
  const id = `${doc.series}-${doc.number}`;
  const c = escapeXml(doc.currencyCode);
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
  ${NS_COMMON}>
${SIGNATURE_PLACEHOLDER}
  <cbc:UBLVersionID>2.1</cbc:UBLVersionID>
  <cbc:CustomizationID schemeAgencyName="PE:SUNAT">2.0</cbc:CustomizationID>
  <cbc:ProfileID schemeName="Tipo de Operacion" schemeAgencyName="PE:SUNAT" schemeURI="urn:pe:gob:sunat:cpe:see:gem:catalogos:catalogo51">${operationType}</cbc:ProfileID>
  <cbc:ID>${escapeXml(id)}</cbc:ID>
  <cbc:IssueDate>${escapeXml(doc.issueDate)}</cbc:IssueDate>
  <cbc:IssueTime>${escapeXml(doc.issueTime ?? '00:00:00')}</cbc:IssueTime>${
    doc.dueDate
      ? `
  <cbc:DueDate>${escapeXml(doc.dueDate)}</cbc:DueDate>`
      : ''
  }
  <cbc:InvoiceTypeCode listID="${operationType}" listAgencyName="PE:SUNAT" listName="Tipo de Documento" listURI="urn:pe:gob:sunat:cpe:see:gem:catalogos:catalogo01">${escapeXml(doc.typeCode)}</cbc:InvoiceTypeCode>
${legendNodes(totals, doc.currencyCode, doc.detraccion)}
  <cbc:DocumentCurrencyCode listID="ISO 4217 Alpha" listName="Currency" listAgencyName="United Nations Economic Commission for Europe">${c}</cbc:DocumentCurrencyCode>
  <cbc:LineCountNumeric>${doc.lines.length}</cbc:LineCountNumeric>
${signatureNode(doc.issuer)}
${supplierNode(doc.issuer)}
${customerNode(doc.customer)}
${paymentNodes(doc.currencyCode, totals.totalAmount, doc.installments, doc.detraccion)}
${taxTotalNode(doc.currencyCode, totals, doc.igvPercent)}
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="${c}">${fmt(totals.lineExtension)}</cbc:LineExtensionAmount>
    <cbc:TaxInclusiveAmount currencyID="${c}">${fmt(totals.totalAmount)}</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="${c}">${fmt(totals.totalAmount)}</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
${doc.lines.map((l, i) => lineNode('InvoiceLine', 'InvoicedQuantity', l, i, doc.currencyCode, doc.igvPercent)).join('\n')}
</Invoice>
`;
  return { xml, documentId: id, totals, operationType };
}

export function buildNoteUbl(doc: CpeNoteDocument): CpeBuildResult {
  assertNoteReferences(doc.issueDate, doc.references);
  const totals = computeCpeTotals(doc.lines, doc.igvPercent);
  const isCredit = doc.kind === 'CREDIT';
  const root = isCredit ? 'CreditNote' : 'DebitNote';
  const id = `${doc.series}-${doc.number}`;
  const c = escapeXml(doc.currencyCode);
  const ref = doc.references[0];
  const refId = `${ref.series}-${ref.number}`;
  const references = doc.references
    .map(
      (r) => `  <cac:BillingReference>
    <cac:InvoiceDocumentReference>
      <cbc:ID>${escapeXml(`${r.series}-${r.number}`)}</cbc:ID>
      <cbc:DocumentTypeCode listAgencyName="PE:SUNAT" listName="Tipo de Documento" listURI="urn:pe:gob:sunat:cpe:see:gem:catalogos:catalogo01">${escapeXml(r.typeCode)}</cbc:DocumentTypeCode>
    </cac:InvoiceDocumentReference>
  </cac:BillingReference>`,
    )
    .join('\n');
  const monetaryTag = isCredit
    ? 'LegalMonetaryTotal'
    : 'RequestedMonetaryTotal';
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<${root} xmlns="urn:oasis:names:specification:ubl:schema:xsd:${root}-2"
  ${NS_COMMON}>
${SIGNATURE_PLACEHOLDER}
  <cbc:UBLVersionID>2.1</cbc:UBLVersionID>
  <cbc:CustomizationID schemeAgencyName="PE:SUNAT">2.0</cbc:CustomizationID>
  <cbc:ID>${escapeXml(id)}</cbc:ID>
  <cbc:IssueDate>${escapeXml(doc.issueDate)}</cbc:IssueDate>
  <cbc:IssueTime>${escapeXml(doc.issueTime ?? '00:00:00')}</cbc:IssueTime>
${legendNodes(totals, doc.currencyCode, doc.detraccion)}
  <cbc:DocumentCurrencyCode listID="ISO 4217 Alpha" listName="Currency" listAgencyName="United Nations Economic Commission for Europe">${c}</cbc:DocumentCurrencyCode>
  <cac:DiscrepancyResponse>
    <cbc:ReferenceID>${escapeXml(refId)}</cbc:ReferenceID>
    <cbc:ResponseCode listAgencyName="PE:SUNAT" listName="${isCredit ? 'Tipo de nota de credito' : 'Tipo de nota de debito'}" listURI="urn:pe:gob:sunat:cpe:see:gem:catalogos:${isCredit ? 'catalogo09' : 'catalogo10'}">${escapeXml(doc.reasonCode)}</cbc:ResponseCode>
    <cbc:Description><![CDATA[${doc.reasonDescription}]]></cbc:Description>
  </cac:DiscrepancyResponse>
${references}
${signatureNode(doc.issuer)}
${supplierNode(doc.issuer)}
${customerNode(doc.customer)}${
    isCredit && doc.installments?.length
      ? `\n${paymentNodes(doc.currencyCode, totals.totalAmount, doc.installments, null)}`
      : ''
  }
${taxTotalNode(doc.currencyCode, totals, doc.igvPercent)}
  <cac:${monetaryTag}>
    <cbc:LineExtensionAmount currencyID="${c}">${fmt(totals.lineExtension)}</cbc:LineExtensionAmount>
    <cbc:TaxInclusiveAmount currencyID="${c}">${fmt(totals.totalAmount)}</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="${c}">${fmt(totals.totalAmount)}</cbc:PayableAmount>
  </cac:${monetaryTag}>
${doc.lines
  .map((l, i) =>
    lineNode(
      isCredit ? 'CreditNoteLine' : 'DebitNoteLine',
      isCredit ? 'CreditedQuantity' : 'DebitedQuantity',
      l,
      i,
      doc.currencyCode,
      doc.igvPercent,
    ),
  )
  .join('\n')}
</${root}>
`;
  return {
    xml,
    documentId: id,
    totals,
    operationType: CONTABILIDAD_CPE_OPERATION_TYPE.VENTA_INTERNA,
  };
}

// ------------------------------------------------------------------
// Resumen diario (boletas y sus notas) y comunicación de baja (facturas)
// ------------------------------------------------------------------

export interface CpeSummaryLine {
  typeCode: string;
  series: string;
  number: string;
  customer: CpeParty;
  currencyCode: string;
  /** 1 adicionar, 2 modificar, 3 anular (catálogo 19). */
  statusCode: '1' | '2' | '3';
  taxableAmount: number;
  exemptAmount: number;
  nonTaxableAmount: number;
  igvAmount: number;
  totalAmount: number;
  reference?: { typeCode: string; series: string; number: string } | null;
}

/** RC-AAAAMMDD-NNNNN / RA-AAAAMMDD-NNNNN */
export function cpeBatchId(
  prefix: 'RC' | 'RA',
  generationDate: string,
  correlative: number,
): string {
  return `${prefix}-${generationDate.replace(/-/g, '')}-${String(correlative).padStart(5, '0')}`;
}

export function buildDailySummaryXml(input: {
  issuer: CpeParty;
  /** Fecha de emisión de los comprobantes resumidos. */
  referenceDate: string;
  /** Fecha de generación del resumen. */
  issueDate: string;
  correlative: number;
  lines: CpeSummaryLine[];
}): { xml: string; documentId: string } {
  const id = cpeBatchId('RC', input.issueDate, input.correlative);
  const lines = input.lines
    .map((l, idx) => {
      const c = escapeXml(l.currencyCode);
      const payments = [
        ['01', l.taxableAmount],
        ['02', l.exemptAmount],
        ['03', l.nonTaxableAmount],
      ]
        .filter(([, amount]) => Number(amount) > 0)
        .map(
          ([code, amount]) =>
            `      <sac:BillingPayment><cbc:PaidAmount currencyID="${c}">${fmt(Number(amount))}</cbc:PaidAmount><cbc:InstructionID>${code}</cbc:InstructionID></sac:BillingPayment>`,
        )
        .join('\n');
      return `  <sac:SummaryDocumentsLine>
    <cbc:LineID>${idx + 1}</cbc:LineID>
    <cbc:DocumentTypeCode>${escapeXml(l.typeCode)}</cbc:DocumentTypeCode>
    <cbc:ID>${escapeXml(`${l.series}-${l.number}`)}</cbc:ID>
    <cac:AccountingCustomerParty>
      <cbc:CustomerAssignedAccountID>${escapeXml(l.customer.docNumber)}</cbc:CustomerAssignedAccountID>
      <cbc:AdditionalAccountID>${escapeXml(l.customer.docType)}</cbc:AdditionalAccountID>
    </cac:AccountingCustomerParty>${
      l.reference
        ? `
    <cac:BillingReference><cac:InvoiceDocumentReference><cbc:ID>${escapeXml(`${l.reference.series}-${l.reference.number}`)}</cbc:ID><cbc:DocumentTypeCode>${escapeXml(l.reference.typeCode)}</cbc:DocumentTypeCode></cac:InvoiceDocumentReference></cac:BillingReference>`
        : ''
    }
    <cac:Status><cbc:ConditionCode>${l.statusCode}</cbc:ConditionCode></cac:Status>
    <sac:TotalAmount currencyID="${c}">${fmt(l.totalAmount)}</sac:TotalAmount>
${payments}
    <cac:TaxTotal>
      <cbc:TaxAmount currencyID="${c}">${fmt(l.igvAmount)}</cbc:TaxAmount>
      <cac:TaxSubtotal>
        <cbc:TaxAmount currencyID="${c}">${fmt(l.igvAmount)}</cbc:TaxAmount>
        <cac:TaxCategory><cac:TaxScheme><cbc:ID>1000</cbc:ID><cbc:Name>IGV</cbc:Name><cbc:TaxTypeCode>VAT</cbc:TaxTypeCode></cac:TaxScheme></cac:TaxCategory>
      </cac:TaxSubtotal>
    </cac:TaxTotal>
  </sac:SummaryDocumentsLine>`;
    })
    .join('\n');
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<SummaryDocuments xmlns="urn:sunat:names:specification:ubl:peru:schema:xsd:SummaryDocuments-1"
  xmlns:sac="urn:sunat:names:specification:ubl:peru:schema:xsd:SunatAggregateComponents-1"
  ${NS_COMMON}>
${SIGNATURE_PLACEHOLDER}
  <cbc:UBLVersionID>2.0</cbc:UBLVersionID>
  <cbc:CustomizationID>1.1</cbc:CustomizationID>
  <cbc:ID>${escapeXml(id)}</cbc:ID>
  <cbc:ReferenceDate>${escapeXml(input.referenceDate)}</cbc:ReferenceDate>
  <cbc:IssueDate>${escapeXml(input.issueDate)}</cbc:IssueDate>
${signatureNode(input.issuer)}
  <cac:AccountingSupplierParty>
    <cbc:CustomerAssignedAccountID>${escapeXml(input.issuer.docNumber)}</cbc:CustomerAssignedAccountID>
    <cbc:AdditionalAccountID>6</cbc:AdditionalAccountID>
    <cac:Party><cac:PartyLegalEntity><cbc:RegistrationName><![CDATA[${input.issuer.name}]]></cbc:RegistrationName></cac:PartyLegalEntity></cac:Party>
  </cac:AccountingSupplierParty>
${lines}
</SummaryDocuments>
`;
  return { xml, documentId: id };
}

export function buildVoidedDocumentsXml(input: {
  issuer: CpeParty;
  referenceDate: string;
  issueDate: string;
  correlative: number;
  documents: {
    typeCode: string;
    series: string;
    number: string;
    reason: string;
  }[];
}): { xml: string; documentId: string } {
  const id = cpeBatchId('RA', input.issueDate, input.correlative);
  const lines = input.documents
    .map(
      (d, idx) => `  <sac:VoidedDocumentsLine>
    <cbc:LineID>${idx + 1}</cbc:LineID>
    <cbc:DocumentTypeCode>${escapeXml(d.typeCode)}</cbc:DocumentTypeCode>
    <sac:DocumentSerialID>${escapeXml(d.series)}</sac:DocumentSerialID>
    <sac:DocumentNumberID>${escapeXml(d.number)}</sac:DocumentNumberID>
    <sac:VoidReasonDescription><![CDATA[${d.reason}]]></sac:VoidReasonDescription>
  </sac:VoidedDocumentsLine>`,
    )
    .join('\n');
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<VoidedDocuments xmlns="urn:sunat:names:specification:ubl:peru:schema:xsd:VoidedDocuments-1"
  xmlns:sac="urn:sunat:names:specification:ubl:peru:schema:xsd:SunatAggregateComponents-1"
  ${NS_COMMON}>
${SIGNATURE_PLACEHOLDER}
  <cbc:UBLVersionID>2.0</cbc:UBLVersionID>
  <cbc:CustomizationID>1.0</cbc:CustomizationID>
  <cbc:ID>${escapeXml(id)}</cbc:ID>
  <cbc:ReferenceDate>${escapeXml(input.referenceDate)}</cbc:ReferenceDate>
  <cbc:IssueDate>${escapeXml(input.issueDate)}</cbc:IssueDate>
${signatureNode(input.issuer)}
  <cac:AccountingSupplierParty>
    <cbc:CustomerAssignedAccountID>${escapeXml(input.issuer.docNumber)}</cbc:CustomerAssignedAccountID>
    <cbc:AdditionalAccountID>6</cbc:AdditionalAccountID>
    <cac:Party><cac:PartyLegalEntity><cbc:RegistrationName><![CDATA[${input.issuer.name}]]></cbc:RegistrationName></cac:PartyLegalEntity></cac:Party>
  </cac:AccountingSupplierParty>
${lines}
</VoidedDocuments>
`;
  return { xml, documentId: id };
}

/** Tipo de documento de identidad (catálogo 06) inferido cuando el registro no lo trae. */
export function inferCustomerDocType(
  docNumber: string,
  explicit?: string | null,
): string {
  if (explicit && explicit.trim()) return explicit.trim();
  const clean = docNumber.trim();
  if (/^\d{11}$/.test(clean)) return '6';
  if (/^\d{8}$/.test(clean)) return '1';
  if (!clean || /^0+$/.test(clean)) return '0';
  return '0';
}
