import { createHash } from 'crypto';
import {
  CONTABILIDAD_CPE_DOCUMENT_KIND,
  CONTABILIDAD_CPE_DOCUMENT_TYPE_CODE,
} from '../constants/contabilidad-cpe.defaults';

export function hashXmlContent(xml: string): string {
  return createHash('sha256').update(xml, 'utf8').digest('hex');
}

export function cpeDocumentKindFromSalesType(documentType: string): string {
  if (documentType === 'BOLETA') return CONTABILIDAD_CPE_DOCUMENT_KIND.BOLETA;
  return CONTABILIDAD_CPE_DOCUMENT_KIND.FACTURA;
}

/** Tipo de comprobante (catálogo 01) a partir de la clase del registro; null si es un lote. */
export function cpeTypeCodeFromDocumentKind(
  documentKind: string,
): string | null {
  switch (documentKind) {
    case CONTABILIDAD_CPE_DOCUMENT_KIND.FACTURA:
      return CONTABILIDAD_CPE_DOCUMENT_TYPE_CODE.FACTURA;
    case CONTABILIDAD_CPE_DOCUMENT_KIND.BOLETA:
      return CONTABILIDAD_CPE_DOCUMENT_TYPE_CODE.BOLETA;
    case CONTABILIDAD_CPE_DOCUMENT_KIND.NOTA_CREDITO:
      return CONTABILIDAD_CPE_DOCUMENT_TYPE_CODE.NOTA_CREDITO;
    case CONTABILIDAD_CPE_DOCUMENT_KIND.NOTA_DEBITO:
      return CONTABILIDAD_CPE_DOCUMENT_TYPE_CODE.NOTA_DEBITO;
    default:
      return null;
  }
}

function unwrapCdata(value: string): string {
  const m = /^<!\[CDATA\[([\s\S]*)\]\]>$/.exec(value.trim());
  return (m ? m[1] : value).trim();
}

/** Comprobantes incluidos en una comunicación de baja (VoidedDocuments UBL). */
export function parseVoidedDocumentsXml(xml: string): {
  typeCode: string;
  series: string;
  number: string;
  reason: string;
}[] {
  const lines = xml.match(
    /<sac:VoidedDocumentsLine>[\s\S]*?<\/sac:VoidedDocumentsLine>/g,
  );
  if (!lines) return [];
  const pick = (block: string, tag: string) =>
    unwrapCdata(
      new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(block)?.[1] ?? '',
    );
  return lines
    .map((block) => ({
      typeCode: pick(block, 'cbc:DocumentTypeCode'),
      series: pick(block, 'sac:DocumentSerialID'),
      number: pick(block, 'sac:DocumentNumberID'),
      reason: pick(block, 'sac:VoidReasonDescription'),
    }))
    .filter((d) => d.series && d.number);
}
