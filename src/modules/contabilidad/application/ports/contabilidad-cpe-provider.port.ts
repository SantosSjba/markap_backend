import type { ContabilidadCpeProviderConfigDto } from '../../domain/repositories/contabilidad-cpe.repository';
import type {
  CpeInvoiceDocument,
  CpeNoteDocument,
} from '../../domain/utils/contabilidad-cpe-ubl.util';

/**
 * Contrato de un proveedor de envío de CPE (OSE/PSE o SUNAT directo). Un
 * adaptador real (infraestructura) implementa esta interfaz y se registra con el
 * token CONTABILIDAD_CPE_PROVIDERS; el emisor lo elige por `code` según la
 * configuración de la entidad legal. Ver docs/CONTABILIDAD_CPE_PROVEEDORES.md.
 */
export type CpeSendKind = 'DOCUMENT' | 'DAILY_SUMMARY' | 'VOIDED_DOCUMENTS';

/**
 * Datos estructurados del comprobante para proveedores con API JSON (p. ej.
 * Nubefact), que arman y firman su propio XML. Los proveedores SOAP usan `xml`.
 */
export type CpeProviderStructuredDocument =
  | {
      kind: 'INVOICE';
      data: CpeInvoiceDocument;
      /** Tipo de cambio (3 decimales) cuando la moneda no es PEN. */
      exchangeRate: number | null;
      customerEmail?: string | null;
      notes?: string | null;
    }
  | {
      kind: 'NOTE';
      data: CpeNoteDocument;
      exchangeRate: number | null;
      customerEmail?: string | null;
      notes?: string | null;
    };

export interface CpeProviderVoidedDocument {
  /** Catálogo 01: 01 factura, 03 boleta, 07 NC, 08 ND. */
  typeCode: string;
  series: string;
  number: string;
  reason: string;
}

export interface CpeProviderSendInput {
  kind: CpeSendKind;
  /** XML UBL sin firmar (el proveedor firma o se firma antes de enviar). */
  xml: string;
  documentRef: string;
  /** Nombre SUNAT: RUC-TT-SERIE-NUMERO (sin extensión) o RUC-RC-AAAAMMDD-NNNNN. */
  fileName: string;
  config: ContabilidadCpeProviderConfigDto;
  /** Token descifrado (null si no aplica). Nunca registrarlo en logs. */
  apiToken: string | null;
  /** Comprobante estructurado (kind DOCUMENT). */
  document?: CpeProviderStructuredDocument | null;
  /** Comprobantes dados de baja (kind VOIDED_DOCUMENTS). */
  voided?: CpeProviderVoidedDocument[] | null;
}

export interface CpeProviderSendOutput {
  sunatStatus: 'SENT' | 'SIMULATED' | 'ACCEPTED' | 'OBSERVED' | 'REJECTED';
  responseCode: string;
  responseMessage: string;
  cdrReference: string | null;
  cdrContent: string | null;
  /** Resumen diario / baja: ticket para consultar luego el estado. */
  ticket: string | null;
  isSimulated: boolean;
  sentAt: Date;
  acceptedAt: Date | null;
  /** Enlaces del OSE/PSE (representación impresa, XML firmado, CDR). */
  pdfUrl?: string | null;
  xmlUrl?: string | null;
  cdrUrl?: string | null;
  qrContent?: string | null;
  hashCode?: string | null;
}

/** Consulta de estado de un envío ya hecho (comprobante o baja). */
export interface CpeProviderQueryInput {
  kind: CpeSendKind;
  documentRef: string;
  /** Comprobante individual (kind DOCUMENT). */
  document?: { typeCode: string; series: string; number: string } | null;
  /** Comprobantes de la baja (kind VOIDED_DOCUMENTS). */
  voided?: CpeProviderVoidedDocument[] | null;
  ticket: string | null;
  config: ContabilidadCpeProviderConfigDto;
  apiToken: string | null;
}

export interface CpeProviderTestResult {
  ok: boolean;
  /** Mensaje en español para el usuario (sin datos sensibles). */
  message: string;
}

export interface CpeProviderCapabilities {
  /** Necesita URL y token del proveedor. */
  requiresCredentials: boolean;
  /** Las boletas se informan con resumen diario (false: el proveedor lo hace). */
  usesDailySummary: boolean;
  /** Las boletas se anulan con la baja del proveedor (no con resumen diario). */
  voidsBoletas: boolean;
  /** Admite «Consultar estado». */
  supportsStatusQuery: boolean;
}

export interface ContabilidadCpeProvider {
  readonly code: string;
  readonly capabilities?: CpeProviderCapabilities;
  send(input: CpeProviderSendInput): Promise<CpeProviderSendOutput>;
  queryStatus?(input: CpeProviderQueryInput): Promise<CpeProviderSendOutput>;
  testConnection?(input: {
    config: ContabilidadCpeProviderConfigDto;
    apiToken: string | null;
  }): Promise<CpeProviderTestResult>;
}

export const CONTABILIDAD_CPE_PROVIDERS = Symbol('CONTABILIDAD_CPE_PROVIDERS');
